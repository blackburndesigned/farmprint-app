# Choose which parts go on an order line

Some customers want only part of a product, for example just the dividers for a tray, or a
tray without its lid. An order line can now include only some of the product's parts.

## In the order window (New Order and Edit Order)

- Each printed part tile under **Parts** has a small round tick in its corner. Clicking the
  tick leaves the part out of the order or puts it back. Clicking the tile itself still picks
  the part for a filament color.
- The header shows how many parts are in the order, for example "2 of 3 parts in this order".
  **All parts** puts every part back.
- Parts left out are dimmed, and they disappear from the 3D preview and the order picture.
- A line needs at least one part. Unticking the last one shows
  "An order line needs at least one part."
- Products with only one printed part show no ticks.
- Color-only and picture-only parts aren't ticked. They keep following the product picture.
- If the product's inscription sits on a part that was left out, the window says so and the
  letters are left out of the picture.

## Price

- **Priced by the sum of part costs:** the line is charged only the costs of the parts in it.
  The window shows "Price from part costs".
- **One fixed price:** the line keeps the product price. A line with some parts left out gets
  a **Line price** field, filled in with the product price, so you can type a lower one.
- **Website orders** keep the price the shop charged.
- Full lines are priced as before.

## Parts and progress

- Only the included parts get part units. Parts to Print, Print!, ANDON, kitting and order
  progress only see those parts.
- In Edit Order, unticking a part that hasn't started removes its parts right away. If any of
  them are already staged, printing or done, Save asks first ("Remove and Save"). Ticking a
  part back adds it as Queued. Raising the quantity adds only the included parts.
- Every change is written to Flow, for example "parts all parts → Tray + Dividers only" and
  "price $25.00 → $18.00".

## Labels

Lines that leave out parts are named everywhere: order cards, kitting cards, order detail,
Parts to Print, ANDON and the order window's line chips. For example "Desk Tray · Dividers
only", "Desk Tray · Tray + Dividers only" or "Desk Tray · without Lid". If a part was later
deleted from the product, the label says "some parts only". Saved line names (with their
"#1" copy numbers) are not rewritten.

## Website orders

New website orders for a shop option that covers only some parts now save those parts on the
line, so raising the quantity later doesn't add the other parts. Older orders are not changed.

## Data

- One new optional column, `order_lines.included_part_ids_json`. Empty (NULL) means all
  parts, so every existing line is unchanged. The database upgrades in place, and the shop
  schema stays at 3.
- Per-part quantities ("3 extra dividers") are not part of this change.
