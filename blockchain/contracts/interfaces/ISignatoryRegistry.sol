// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title ISignatoryRegistry
 * @notice Manages committee signatories authorized to sign fund release disbursements
 *         and signatory-set rotations with EIP-712 replay protection.
 */
interface ISignatoryRegistry {
    event SignatoryAdded(address indexed signatory, address signer1, address signer2, uint256 nonce);
    event SignatoryRemoved(address indexed signatory, address signer1, address signer2, uint256 nonce);

    function addSignatory(address signatory, uint256 deadline, bytes[] calldata signatures) external;
    function removeSignatory(address signatory, uint256 deadline, bytes[] calldata signatures) external;

    function isSignatory(address account) external view returns (bool);
    function signatoryCount() external view returns (uint256);
    function nonce() external view returns (uint256);
    function getSignatories() external view returns (address[] memory);

    function verifyTwoOfThree(
        bytes32 digest,
        bytes[] calldata signatures
    ) external view returns (address signer1, address signer2);

    function addDigest(address signatory, uint256 nonce_, uint256 deadline) external view returns (bytes32);
    function removeDigest(address signatory, uint256 nonce_, uint256 deadline) external view returns (bytes32);
}
