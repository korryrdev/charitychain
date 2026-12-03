// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {IIntegrityMonitor} from "./interfaces/IIntegrityMonitor.sol";
import {IPeriodAnchor} from "./interfaces/IPeriodAnchor.sol";
import {Errors} from "./libraries/Errors.sol";

/**
 * @title IntegrityMonitor
 * @notice Watches for divergence between the daily Merkle root anchored on PeriodAnchor
 *         and an independently observed root delivered by an authorized oracle / Chainlink
 *         Functions consumer. Emits IntegrityAlert on mismatch without modifying past anchors.
 */
contract IntegrityMonitor is IIntegrityMonitor, AccessControl, Pausable {
    bytes32 public constant REQUESTER_ROLE = keccak256("REQUESTER_ROLE");
    bytes32 public constant ORACLE_ROLE = keccak256("ORACLE_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    IPeriodAnchor public immutable periodAnchor;

    struct RequestRecord {
        uint32 day;
        bool exists;
        bool fulfilled;
    }

    mapping(bytes32 => RequestRecord) private _requests;
    mapping(uint32 => bool) private _dailyAlertRaised;
    uint256 private _nonce;

    constructor(
        address admin,
        address requester,
        address oracle,
        address periodAnchorAddress
    ) {
        if (
            admin == address(0) ||
            requester == address(0) ||
            oracle == address(0) ||
            periodAnchorAddress == address(0)
        ) {
            revert Errors.ZeroAddress();
        }
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        _grantRole(REQUESTER_ROLE, requester);
        _grantRole(ORACLE_ROLE, oracle);

        periodAnchor = IPeriodAnchor(periodAnchorAddress);
    }

    receive() external payable {
        revert Errors.DirectEthRejected();
    }

    /**
     * @notice Opens an integrity verification request for an already-anchored calendar day (YYYYMMDD).
     */
    function requestCheck(uint32 day)
        external
        onlyRole(REQUESTER_ROLE)
        whenNotPaused
        returns (bytes32 requestId)
    {
        if (!periodAnchor.isDayAnchored(day)) {
            revert Errors.DayNotAnchored(day);
        }

        requestId = keccak256(abi.encode(address(this), day, _nonce));
        unchecked {
            ++_nonce;
        }
        _requests[requestId] = RequestRecord({day: day, exists: true, fulfilled: false});

        emit CheckRequested(requestId, day);
    }

    /**
     * @notice Delivers the independently observed daily Merkle root for comparison against PeriodAnchor.
     */
    function handleCheckResponse(
        bytes32 requestId,
        uint32 day,
        bytes32 observedRoot
    ) external onlyRole(ORACLE_ROLE) whenNotPaused {
        RequestRecord storage req = _requests[requestId];
        if (!req.exists) revert Errors.RequestNotFound(requestId);
        if (req.fulfilled) revert Errors.RequestAlreadyFulfilled(requestId);
        if (req.day != day) revert Errors.DayMismatch(req.day, day);

        req.fulfilled = true;
        bytes32 anchoredRoot = periodAnchor.dailyRoot(day);
        uint64 nowSec = uint64(block.timestamp);

        if (anchoredRoot == observedRoot) {
            emit IntegrityVerified(day, observedRoot, nowSec);
        } else {
            _dailyAlertRaised[day] = true;
            emit IntegrityAlert(day, anchoredRoot, observedRoot, nowSec);
        }
    }

    function dailyAlertRaised(uint32 day) external view returns (bool) {
        return _dailyAlertRaised[day];
    }

    function anchorOf(uint32 day) external view returns (bytes32) {
        return periodAnchor.dailyRoot(day);
    }

    function isOpen(bytes32 requestId) external view returns (bool) {
        RequestRecord storage req = _requests[requestId];
        return req.exists && !req.fulfilled;
    }

    function dayOf(bytes32 requestId) external view returns (uint32) {
        return _requests[requestId].day;
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }
}
