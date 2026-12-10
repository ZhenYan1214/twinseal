// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Sentinel
/// @notice A public record of what owners decided about payees, shared by every mandate of a TwinSealVault.
///
///         One agent's lesson protects every other agent. The record has three counts per payee, each one
///         counting distinct owners:
///         - vouches: owners who put the payee on a mandate's list (signed with both keys), or approved a
///           payment to it that their agent had to ask about;
///         - flags: owners who rejected such a payment and flagged the payee, or flagged a payee their vault
///           had already paid;
///         - attempts: owners whose agent was told to pay the payee and was refused.
///
///         Each owner has one stance per payee, and their latest decision is the one that counts: flagging
///         takes back that owner's vouch, vouching takes back that owner's flag.
///
///         Only the vault writes here, and only as a side effect of something an owner or their agent really
///         did in the vault: an owner can flag only a payee their agent asked to pay or their vault paid.
///         Anyone can read it, with or without a vault. A vault refuses to pay a flagged payee that isn't on
///         the owner's own list.
contract Sentinel {
    enum Status {
        Unknown, // nobody has vouched or flagged
        Trusted, // at least one vouch, no flags
        Disputed, // flagged (refused unless listed), but more owners vouch for it than flag it
        Flagged // flagged, by at least as many owners as vouch for it
    }

    struct Record {
        uint32 vouches;
        uint32 flags;
        uint32 attempts;
        uint64 firstSeen; // block time of the first entry
    }

    uint8 private constant VOUCH = 1;
    uint8 private constant FLAG = 2;
    uint8 private constant STANCE = 3; // mask of the two above
    uint8 private constant ATTEMPT = 4;

    /// @notice The only writer.
    address public immutable vault;

    mapping(address payee => Record) private _records;
    /// @notice Bits: 1 = this owner vouches, 2 = this owner flags (never both), 4 = this owner's agent was refused.
    mapping(address payee => mapping(address owner => uint8)) public stanceOf;
    address[] private _seen;

    event Vouched(address indexed payee, address indexed owner, uint32 vouches, uint32 flags);
    event Flagged(address indexed payee, address indexed owner, uint32 vouches, uint32 flags);
    event Attempted(address indexed payee, address indexed owner, uint32 attempts);

    error NotVault();

    constructor() {
        vault = msg.sender;
    }

    modifier onlyVault() {
        if (msg.sender != vault) revert NotVault();
        _;
    }

    // ================================================================== written by the vault

    function vouch(address payee, address owner) external onlyVault {
        uint8 st = stanceOf[payee][owner];
        if (st & VOUCH != 0) return;
        Record storage r = _touch(payee);
        if (st & FLAG != 0) r.flags--;
        r.vouches++;
        stanceOf[payee][owner] = (st & ~STANCE) | VOUCH;
        emit Vouched(payee, owner, r.vouches, r.flags);
    }

    function flag(address payee, address owner) external onlyVault {
        uint8 st = stanceOf[payee][owner];
        if (st & FLAG != 0) return;
        Record storage r = _touch(payee);
        if (st & VOUCH != 0) r.vouches--;
        r.flags++;
        stanceOf[payee][owner] = (st & ~STANCE) | FLAG;
        emit Flagged(payee, owner, r.vouches, r.flags);
    }

    function attempt(address payee, address owner) external onlyVault {
        uint8 st = stanceOf[payee][owner];
        if (st & ATTEMPT != 0) return;
        Record storage r = _touch(payee);
        r.attempts++;
        stanceOf[payee][owner] = st | ATTEMPT;
        emit Attempted(payee, owner, r.attempts);
    }

    // ================================================================== read by anyone

    /// @notice The two counts that decide a payment.
    function counts(address payee) external view returns (uint32 vouches, uint32 flags) {
        Record storage r = _records[payee];
        return (r.vouches, r.flags);
    }

    function record(address payee) external view returns (Record memory) {
        return _records[payee];
    }

    function status(address payee) public view returns (Status) {
        Record storage r = _records[payee];
        if (r.flags != 0) return r.flags >= r.vouches ? Status.Flagged : Status.Disputed;
        return r.vouches != 0 ? Status.Trusted : Status.Unknown;
    }

    /// @notice How many payees have a record.
    function count() external view returns (uint256) {
        return _seen.length;
    }

    /// @notice Records `start` to `start + n - 1`, oldest first, for pages that list them.
    function list(uint256 start, uint256 n)
        external
        view
        returns (address[] memory payees, Record[] memory records, Status[] memory statuses)
    {
        uint256 total = _seen.length;
        if (start > total) start = total;
        if (n > total - start) n = total - start;
        payees = new address[](n);
        records = new Record[](n);
        statuses = new Status[](n);
        for (uint256 i = 0; i < n; i++) {
            address p = _seen[start + i];
            payees[i] = p;
            records[i] = _records[p];
            statuses[i] = status(p);
        }
    }

    function _touch(address payee) private returns (Record storage r) {
        r = _records[payee];
        if (r.firstSeen == 0) {
            r.firstSeen = uint64(block.timestamp);
            _seen.push(payee);
        }
    }
}
