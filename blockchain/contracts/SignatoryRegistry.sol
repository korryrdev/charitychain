// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ISignatoryRegistry} from "./interfaces/ISignatoryRegistry.sol";
import {Errors} from "./libraries/Errors.sol";

/**
 * @title SignatoryRegistry
 * @notice Maintains the set of authorized committee signatories for 2-of-N disbursement approval
 *         and rotation with EIP-712 domain separation, nonces, and deadlines.
 */
contract SignatoryRegistry is ISignatoryRegistry, AccessControl, EIP712 {
    using ECDSA for bytes32;

    bytes32 public constant SIGNATORY_ADMIN_ROLE = keccak256("SIGNATORY_ADMIN_ROLE");
    uint256 public constant MIN_SIGNATORIES = 2;

    bytes32 private constant ADD_TYPEHASH =
        keccak256("AddSignatory(address signatory,uint256 nonce,uint256 deadline)");
    bytes32 private constant REMOVE_TYPEHASH =
        keccak256("RemoveSignatory(address signatory,uint256 nonce,uint256 deadline)");

    address[] private _signatories;
    mapping(address => bool) private _isSignatory;
    uint256 private _nonce;

    constructor(address admin, address[] memory initialSignatories)
        EIP712("CharityChain SignatoryRegistry", "1")
    {
        if (admin == address(0)) revert Errors.ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(SIGNATORY_ADMIN_ROLE, admin);

        for (uint256 i = 0; i < initialSignatories.length; i++) {
            address sig = initialSignatories[i];
            if (sig == address(0)) revert Errors.ZeroAddress();
            if (_isSignatory[sig]) revert Errors.AlreadySignatory(sig);

            _isSignatory[sig] = true;
            _signatories.push(sig);
        }
    }

    receive() external payable {
        revert Errors.DirectEthRejected();
    }

    function isSignatory(address account) external view returns (bool) {
        return _isSignatory[account];
    }

    function signatoryCount() external view returns (uint256) {
        return _signatories.length;
    }

    function nonce() external view returns (uint256) {
        return _nonce;
    }

    function getSignatories() external view returns (address[] memory) {
        return _signatories;
    }

    /**
     * @notice Verifies two distinct valid ECDSA signatures over an EIP-712 digest from
     *         currently registered signatories.
     */
    function verifyTwoOfThree(
        bytes32 digest,
        bytes[] calldata signatures
    ) public view returns (address signer1, address signer2) {
        if (signatures.length != 2) {
            revert Errors.InvalidSignatureCount(signatures.length);
        }

        signer1 = digest.recover(signatures[0]);
        signer2 = digest.recover(signatures[1]);

        if (signer1 == signer2) revert Errors.DuplicateSigner(signer1);
        if (!_isSignatory[signer1]) revert Errors.NotASignatory(signer1);
        if (!_isSignatory[signer2]) revert Errors.NotASignatory(signer2);

        return (signer1, signer2);
    }

    /**
     * @notice Adds a signatory with EIP-712 approval of 2 existing signatories (or admin bootstrap
     *         while fewer than 2 signatories exist).
     */
    function addSignatory(
        address signatory,
        uint256 deadline,
        bytes[] calldata signatures
    ) external {
        if (signatory == address(0)) revert Errors.ZeroAddress();
        if (_isSignatory[signatory]) revert Errors.AlreadySignatory(signatory);
        if (block.timestamp > deadline) revert Errors.AuthorizationExpired(deadline);

        address signer1;
        address signer2;
        uint256 currentNonce = _nonce;

        if (_signatories.length >= MIN_SIGNATORIES) {
            bytes32 digest = _addDigest(signatory, currentNonce, deadline);
            (signer1, signer2) = verifyTwoOfThree(digest, signatures);
            _nonce = currentNonce + 1;
        } else {
            _checkRole(SIGNATORY_ADMIN_ROLE);
        }

        _isSignatory[signatory] = true;
        _signatories.push(signatory);

        emit SignatoryAdded(signatory, signer1, signer2, currentNonce);
    }

    /**
     * @notice Removes a signatory with EIP-712 approval of 2 existing signatories while
     *         preserving the minimum quorum floor.
     */
    function removeSignatory(
        address signatory,
        uint256 deadline,
        bytes[] calldata signatures
    ) external {
        if (!_isSignatory[signatory]) revert Errors.NotASignatory(signatory);
        if (_signatories.length <= MIN_SIGNATORIES) {
            revert Errors.MinSignatoriesReached(_signatories.length);
        }
        if (block.timestamp > deadline) revert Errors.AuthorizationExpired(deadline);

        uint256 currentNonce = _nonce;
        bytes32 digest = _removeDigest(signatory, currentNonce, deadline);
        (address signer1, address signer2) = verifyTwoOfThree(digest, signatures);

        _nonce = currentNonce + 1;
        _isSignatory[signatory] = false;

        for (uint256 i = 0; i < _signatories.length; i++) {
            if (_signatories[i] == signatory) {
                _signatories[i] = _signatories[_signatories.length - 1];
                _signatories.pop();
                break;
            }
        }

        emit SignatoryRemoved(signatory, signer1, signer2, currentNonce);
    }

    function addDigest(address signatory, uint256 nonce_, uint256 deadline) external view returns (bytes32) {
        return _addDigest(signatory, nonce_, deadline);
    }

    function removeDigest(address signatory, uint256 nonce_, uint256 deadline) external view returns (bytes32) {
        return _removeDigest(signatory, nonce_, deadline);
    }

    function _addDigest(address signatory, uint256 nonce_, uint256 deadline) internal view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(ADD_TYPEHASH, signatory, nonce_, deadline)));
    }

    function _removeDigest(address signatory, uint256 nonce_, uint256 deadline) internal view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(REMOVE_TYPEHASH, signatory, nonce_, deadline)));
    }
}
