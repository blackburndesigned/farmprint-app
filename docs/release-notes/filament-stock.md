# Filament stock

FarmPrint now keeps track of how much filament is on the shelf. Each color holds spools, and
grams come off the open spool when a part is marked Printed. Everything stays on this Mac:
stock is never published or synced.

## The Filament page

- A new **Filament** tab (⇧⌘F) after Overstock, with a spool icon, shows every color as a
  spool standing on a wire rack, with its name, brand and line, and grams on a label on the
  shelf edge. Sealed spares stand behind the open spool.
- **Group by** Material, Brand or Vendor, and **Comfortable** or **Compact** spools.
- **Rack | List** switches to a plain table with the same figures. The choice is remembered.
- Arrow keys move between spools; Enter or a click opens the side panel; Esc closes it.

## The side panel

Click a spool to see it face-on, with:
- **About 520 g** on hand, the margin ("± 10 g"), and when it was last checked: "Weighed 3
  days ago", "Counted by hand", "Added today" or **Not weighed yet**.
- How many more of each product it covers ("about 6 more Desk Trays"), counting only
  products whose parts in this color have weights.
- What the queue still needs.
- Each spool with **Open**, **Weigh…** and **Mark finished**, and **+ Add spool**.
- **Levels**: the color's low-stock level (blank uses the shop's), the empty spool's weight
  and the usual roll size. Blank means unknown.
- Recent history: prints, failed prints, weigh-ins and spools added, with undone ones struck
  through.

## Weigh and Add spool

- **Weigh…** asks for the scale reading of spool and filament and the empty spool's weight
  (filled in once known). Before saving it shows the filament left and how far that is from
  what FarmPrint expected, for example "About 600 g of filament. That's about 40 g less than
  FarmPrint expected (640 g)."
- **+ Add spool** adds a roll: its filament grams, and optionally the empty spool's weight
  and the price. Untick **Still sealed** for a roll that's already open and type the grams left.

## Low, Short and Out

- **Low**: on hand is under the low-stock level (the color's, else the shop's 200 g), or will
  be once the queue prints.
- **Short 140 g**: the queue needs more than is on hand, after the margin.
- **Out**: nothing on hand.
- Pills show on the rack, the list, the Filament Library sheet and Parts to Print color group
  headers (By Color). The Filament tab's badge counts colors that are Low, Short or Out.
- Colors with no spools are **Not tracked** and never show a pill.

## Filament Library

The library sheet stays the quick add-and-pick sheet. It shows the same pills, and **Open
Filament shelf** goes to the Filament page.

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

The Test bench tools (the Settings switch and the burst in New Order) are now in dev builds
only, even when the setting was saved on. Orders the burst makes are saved with the source
`test_bench`.
They behave like manual orders everywhere (price, labels, Insights, editing) except stock,
and the order detail shows "manual (Test bench)".

## Data

- New local tables `filament_spools` and `filament_ledger`, three optional columns on
  `filaments`, and the `inventory` settings key. The database upgrades in place and the
  shop schema stays at 3.
- One more command, `set_filament_stock_levels`. The snapshot also says how each spool was
  last checked and how much printed since.
- The stock strip at Print!, the New Order check, Order soon and run-out dates come in a
  later release.
