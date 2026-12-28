// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title ZecClearEscrow
 * @notice Shielded ZEC -> BNB Smart Chain atomic SHA-256 HTLC payment & selective-disclosure settlement rail.
 * @dev Built for the BNB Privacy Hackathon — Shielded Labs x NoirWallet Track.
 *      - Uses EVM SHA-256 precompile (0x02) matching Zcash OP_SHA256 hashlocks.
 *      - Never stores plaintext invoice ID, merchant name, memo, or ZEC amount on-chain; binds only invoiceCommitment.
 *      - Supports gasless relayer payouts to fresh 0-nonce BNB recipient wallets with bounded relayerFee.
 *      - Anchors a Merkle receiptRoot on settlement so recipients/auditors can verify selective-disclosure receipts on-chain.
 */
contract ZecClearEscrow {
    enum OrderStatus {
        NONE,
        OPEN,
        CLAIMED,
        REFUNDED
    }

    struct Order {
        address payable maker;
        address payable recipient;
        uint128 amount;
        uint128 maxRelayerFee;
        bytes32 hashlock;
        bytes32 invoiceCommitment;
        uint64 timelock;
        uint64 settledAt;
        OrderStatus status;
        bytes32 zecTxHash;
        bytes32 receiptRoot;
    }

    struct BatchOrderInput {
        bytes32 orderId;
        address payable recipient;
        uint128 amount;
        uint128 maxRelayerFee;
        bytes32 hashlock;
        bytes32 invoiceCommitment;
        uint64 timelock;
    }

    uint256 private _locked = 1;
    uint256 public totalOrders;
    uint256 public totalSettledOrders;
    uint256 public totalSettledVolumeWei;

    mapping(bytes32 => Order) public orders;

    event OrderCreated(
        bytes32 indexed orderId,
        address indexed maker,
        address indexed recipient,
        uint256 amount,
        bytes32 hashlock,
        bytes32 invoiceCommitment,
        uint64 timelock,
        uint256 maxRelayerFee
    );

    event OrderClaimed(
        bytes32 indexed orderId,
        address indexed recipient,
        address indexed relayer,
        uint256 netPayout,
        uint256 relayerFee,
        bytes32 preimage,
        bytes32 zecTxHash,
        bytes32 receiptRoot
    );

    event OrderRefunded(
        bytes32 indexed orderId,
        address indexed maker,
        uint256 amount
    );

    error ReentrantCall();
    error OrderAlreadyExists();
    error OrderNotOpen();
    error InvalidRecipient();
    error InvalidAmount();
    error InvalidHashlock();
    error InvalidTimelock();
    error InvalidRelayerFee();
    error InvalidPreimage();
    error InvalidReceiptRoot();
    error TimelockNotExpired();
    error UnauthorizedRefund();
    error BatchValueMismatch();
    error TransferFailed();

    modifier nonReentrant() {
        if (_locked != 1) revert ReentrantCall();
        _locked = 2;
        _;
        _locked = 1;
    }

    /**
     * @notice Lock native BNB in an atomic SHA-256 HTLC payment order.
     */
    function createOrder(
        bytes32 orderId,
        address payable recipient,
        bytes32 hashlock,
        bytes32 invoiceCommitment,
        uint64 timelock,
        uint128 maxRelayerFee
    ) external payable {
        _createOrder(
            orderId,
            recipient,
            uint128(msg.value),
            maxRelayerFee,
            hashlock,
            invoiceCommitment,
            timelock
        );
    }

    /**
     * @notice Lock multiple BNB payment orders atomically (shielded payroll / multi-merchant batch).
     */
    function createBatchOrders(BatchOrderInput[] calldata items) external payable {
        uint256 sum;
        uint256 len = items.length;
        if (len == 0) revert InvalidAmount();
        for (uint256 i = 0; i < len; ) {
            BatchOrderInput calldata it = items[i];
            sum += it.amount;
            _createOrder(
                it.orderId,
                it.recipient,
                it.amount,
                it.maxRelayerFee,
                it.hashlock,
                it.invoiceCommitment,
                it.timelock
            );
            unchecked { ++i; }
        }
        if (sum != msg.value) revert BatchValueMismatch();
    }

    /**
     * @notice Claim an open order by revealing the 32-byte SHA-256 preimage and anchoring the selective-disclosure receiptRoot.
     * @dev Callable by anyone (recipient or gasless relayer). Enables 0-nonce fresh BNB wallet payouts.
     */
    function claimPayment(
        bytes32 orderId,
        bytes32 preimage,
        bytes32 zecTxHash,
        bytes32 receiptRoot,
        uint256 relayerFee
    ) external nonReentrant {
        Order storage o = orders[orderId];
        if (o.status != OrderStatus.OPEN) revert OrderNotOpen();
        if (sha256(abi.encodePacked(preimage)) != o.hashlock) revert InvalidPreimage();
        if (receiptRoot == bytes32(0)) revert InvalidReceiptRoot();
        if (relayerFee > o.maxRelayerFee || relayerFee >= o.amount) revert InvalidRelayerFee();

        uint256 netPayout = uint256(o.amount) - relayerFee;
        address payable recipient = o.recipient;

        // Effects before interactions
        o.status = OrderStatus.CLAIMED;
        o.settledAt = uint64(block.timestamp);
        o.zecTxHash = zecTxHash;
        o.receiptRoot = receiptRoot;
        totalSettledOrders += 1;
        totalSettledVolumeWei += o.amount;

        emit OrderClaimed(
            orderId,
            recipient,
            msg.sender,
            netPayout,
            relayerFee,
            preimage,
            zecTxHash,
            receiptRoot
        );

        (bool okRecipient, ) = recipient.call{value: netPayout}("");
        if (!okRecipient) revert TransferFailed();

        if (relayerFee > 0) {
            (bool okRelayer, ) = payable(msg.sender).call{value: relayerFee}("");
            if (!okRelayer) revert TransferFailed();
        }
    }

    /**
     * @notice Trustless refund to maker after timelock expiry if the ZEC leg was never settled.
     */
    function refundOrder(bytes32 orderId) external nonReentrant {
        Order storage o = orders[orderId];
        if (o.status != OrderStatus.OPEN) revert OrderNotOpen();
        if (block.timestamp < o.timelock) revert TimelockNotExpired();
        if (msg.sender != o.maker) revert UnauthorizedRefund();

        uint256 amt = o.amount;
        address payable maker = o.maker;
        o.status = OrderStatus.REFUNDED;

        emit OrderRefunded(orderId, maker, amt);

        (bool ok, ) = maker.call{value: amt}("");
        if (!ok) revert TransferFailed();
    }

    /**
     * @notice Verify a sorted-pair Keccak256 Merkle inclusion proof against a settled order's anchored receiptRoot.
     * @dev Enables selective disclosure of individual invoice/receipt fields to merchants or auditors without revealing hidden fields.
     */
    function verifyReceiptLeaf(
        bytes32 orderId,
        bytes32 leaf,
        bytes32[] calldata proof
    ) external view returns (bool) {
        Order storage o = orders[orderId];
        if (o.status != OrderStatus.CLAIMED) return false;
        bytes32 computed = leaf;
        uint256 len = proof.length;
        for (uint256 i = 0; i < len; ) {
            bytes32 sibling = proof[i];
            if (computed <= sibling) {
                computed = keccak256(abi.encodePacked(computed, sibling));
            } else {
                computed = keccak256(abi.encodePacked(sibling, computed));
            }
            unchecked { ++i; }
        }
        return computed == o.receiptRoot;
    }

    function _createOrder(
        bytes32 orderId,
        address payable recipient,
        uint128 amount,
        uint128 maxRelayerFee,
        bytes32 hashlock,
        bytes32 invoiceCommitment,
        uint64 timelock
    ) internal {
        if (orders[orderId].status != OrderStatus.NONE) revert OrderAlreadyExists();
        if (recipient == address(0)) revert InvalidRecipient();
        if (amount == 0) revert InvalidAmount();
        if (hashlock == bytes32(0)) revert InvalidHashlock();
        if (timelock <= block.timestamp) revert InvalidTimelock();
        if (maxRelayerFee >= amount) revert InvalidRelayerFee();

        orders[orderId] = Order({
            maker: payable(msg.sender),
            recipient: recipient,
            amount: amount,
            maxRelayerFee: maxRelayerFee,
            hashlock: hashlock,
            invoiceCommitment: invoiceCommitment,
            timelock: timelock,
            settledAt: 0,
            status: OrderStatus.OPEN,
            zecTxHash: bytes32(0),
            receiptRoot: bytes32(0)
        });

        totalOrders += 1;

        emit OrderCreated(
            orderId,
            msg.sender,
            recipient,
            amount,
            hashlock,
            invoiceCommitment,
            timelock,
            maxRelayerFee
        );
    }
}
