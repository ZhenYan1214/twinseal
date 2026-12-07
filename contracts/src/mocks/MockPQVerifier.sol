// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IMLDSA65Verifier} from "../TwinSealVault.sol";

/// @notice Test stand-in for the ML-DSA-65 verifier, for unit tests and `make anvil` only.
///         A "signature" is 3309 bytes whose first 32 bytes are keccak256(pk, digest).
///         The real verifier (ZKNOX_dilithium65, Shanghai port) is used on the fork and on Aevum.
contract MockPQVerifier is IMLDSA65Verifier {
    function verify(bytes calldata pk, bytes32 m, bytes calldata signature) external pure returns (bytes4) {
        if (signature.length != 3309) return 0xFFFFFFFF;
        if (bytes32(signature[0:32]) != keccak256(abi.encodePacked(pk, m))) return 0xFFFFFFFF;
        return IMLDSA65Verifier.verify.selector;
    }

    function fakeSign(bytes calldata pk, bytes32 m) external pure returns (bytes memory sig) {
        sig = new bytes(3309);
        bytes32 h = keccak256(abi.encodePacked(pk, m));
        assembly {
            mstore(add(sig, 32), h)
        }
    }
}
