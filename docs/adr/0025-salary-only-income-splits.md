# Base recurring splits on the salary recorded for each pay cycle

This revises the allocation basis in [ADR 0013](0013-per-cycle-income-split-allocation-snapshots.md) because a freelance payment into the payroll card could otherwise redistribute money without the user's consent. Apply the recurring split only to the cycle's salary entry and leave additional income in its assigned channel. A current-cycle salary correction updates the existing entry and its allocations together, while a change scheduled for next payday leaves this cycle untouched. Preserve completed cycles and count each salary once.

The regular income amount can be an estimate. Correcting that estimate changes the split for the selected cycle, while recording an unrelated payment leaves it alone. Retain the current allocation and request a decision if recalculating it would leave a channel short. Otherwise apply the revised rule immediately.
