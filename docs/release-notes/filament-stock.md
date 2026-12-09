# Filament stock

FarmPrint now keeps track of how much filament is on the shelf. Each color holds spools, and
grams come off the open spool when a part is marked Printed. Everything stays on this Mac:
stock is never published or synced.

## The Filament page

- A new **Filament** tab (⇧⌘F) after Overstock lists every color with its brand and line,
  the grams on hand and its spools ("1 open, 1 sealed").
- **Spools** shows each roll: open spools with their grams left and **Mark finished**,
  sealed spools with **Open**.
- **+ Add spool** adds a roll to a color: its filament grams, and optionally the empty
  spool's weight and the price. Untick **Still sealed** for a roll that's already open.
- Colors that were counted by hand before this release show **Not weighed yet**.

## First start after the update

Each color that had grams typed in becomes one open spool holding those grams. Its size is
unknown and it is marked **Not weighed yet**. Nothing printed before the update is
counted, and nothing is guessed: colors with no grams get no spool.

## When grams come off

- A part takes its typed grams off its color when it is first marked Printed (or any later
  step). Doing the same step twice takes nothing more.
- Moving the part back, or **Undo**, puts exactly those grams back, once.
- Changing a printed part's color moves its grams to the new color.
- Pulling a part from Overstock takes nothing: it wasn't printed.
- Sample-shop orders and Test bench orders never take filament.
- Deleting an order doesn't put grams back.

## Failed prints

Marking a print failed asks **How much filament did the failed print use?** with one field
filled in with 100%. Type a share and press Enter, or press Enter or **Skip** to count the whole
part. Numbers outside 0 to 100 can't be saved. On the Printers page the same field sits
inside the **Mark Failed** window. A part that fails after it was printed keeps its print
and adds nothing.

## When the open spool runs out

Sealed spools are never opened for you. When the open spool runs out, the rest of the
print is noted as missing and the Filament page asks, in a line at the top, which sealed
spool you opened. Picking one moves those grams onto it. It never blocks anything.

## New colors

New colors no longer get an invented 1000 g and $22.99/kg. Cost and grams start blank,
and blank means unknown.

## Test bench orders

Orders made by the Test bench burst in New Order are saved with the source `test_bench`.
They behave like manual orders everywhere (price, labels, Insights, editing) except stock,
and the order detail shows "manual (Test bench)".

## Data

- New local tables `filament_spools` and `filament_ledger`, three optional columns on
  `filaments`, and the `inventory` settings key. The database upgrades in place and the
  shop schema stays at 3.
- Low-stock warnings, the stock strip at Print!, and the spool shelf come in later releases.
