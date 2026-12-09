// SPDX-License-Identifier: MIT
pragma solidity ^0.8.25;

import {Test} from "forge-std/Test.sol";
import {ZKNOX_dilithium65} from "../src/ZKNOX_dilithium65.sol";
import {F1600Helper} from "./F1600Helper.sol";

contract NotTheHelper {
    function f() external pure returns (uint256) {
        return 1;
    }
}

/// The verifier is bound to one Keccak-f[1600] helper by its code. The constructor checks keccak256 of the
/// helper's code (the same on every chain); verify compares EXTCODEHASH with the value read at construction,
/// because zkEVM chains such as QDay Aevum don't report keccak256 as EXTCODEHASH.
contract Dilithium65HelperTest is Test {
    function test_constructorRejectsOtherCode() public {
        address fake = address(new NotTheHelper());
        vm.expectRevert(ZKNOX_dilithium65.BadHelper.selector);
        new ZKNOX_dilithium65(fake);
    }

    function test_constructorRejectsAnEmptyAddress() public {
        vm.expectRevert(ZKNOX_dilithium65.BadHelper.selector);
        new ZKNOX_dilithium65(address(0xBEEF));
    }

    function test_constructorAcceptsTheHelper() public {
        address helper = F1600Helper.deploy(vm);
        ZKNOX_dilithium65 d = new ZKNOX_dilithium65(helper);
        assertEq(d.f1600Helper(), helper);
    }

    function test_verifyRefusesOnceTheHelperCodeChanges() public {
        address helper = F1600Helper.deploy(vm);
        ZKNOX_dilithium65 d = new ZKNOX_dilithium65(helper);
        vm.etch(helper, type(NotTheHelper).runtimeCode);
        vm.expectRevert(ZKNOX_dilithium65.BadHelper.selector);
        d.verify(new bytes(40), bytes32(0), new bytes(3309));
        vm.expectRevert(ZKNOX_dilithium65.BadHelper.selector);
        d.verify(new bytes(40), new bytes(32), new bytes(3309), "");
    }
}
