export const customers = [
  "Fern & Finch", "Kite Loom", "Copper Hollow", "Bright Thimble", "Orchid Quay",
  "Linen Harbor", "Field & Fable", "Mosswheel", "Cloudberry Lane", "Pebble Parcel",
  "Indigo Burrow", "Pollen Pier", "Larkspur Goods", "Dawn Apron", "Quiet Oar",
  "Jade Rook", "Woven Brook", "Sumac & Silk", "Violet Basin", "Maple Lantern",
];
export const owners = ["Iris Vale", "Noel Pike", "Mina Reed", "Leo Bay", "Ari Moss"];
export const agents = ["Pip", "Wren", "Poppy", "Scout"];

// Oldest to newest, with the recorded outcome for each selectable brick.
const history = (report, previous, weekly = false) => Array.from({ length: 12 }, (_, i) => {
  const missed = i === 4;
  const date = new Date(Date.UTC(2026, 11, weekly ? 28 - (11 - i) * 7 : 19 + i)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return [date, date + (missed ? " · Missed" : " · Done"), missed ? "off" : "good",
    missed ? "No run recorded." : i === 11 ? report : previous];
});

const stock = "Reorder the linen tote (4 days left), reed basket (5 days) and blue apron (6 days). All 21 other items have at least a week of stock.";
const sales = "The store received 162 orders. The previous week had 150. Eight of the 12 additional orders included a new arrival.";
const links = "All 84 links opened, including 24 products, 12 collections and 48 pages. No redirects or errors.";
const gifts = "Linen tote, reed basket, clay mug, oak spoon and blue apron. The mug and apron are new this week.";
export const templates = [
  ["Launch the spring collection", "Get all 24 pieces ready for the spring shop opening.",
    "The page is ready for review. Two pieces still need photos.", "once", {
      status: "Waiting", unassigned: true, wait: "Studio team to send two photos", channels: ["studio", "store"],
      full: "All 24 items have prices and descriptions. The linen tote and reed basket still need photos. Keep the collection hidden until those photos arrive and the page is approved.",
      parts: [
        { title: "Check stock and prices", status: "Done", agent: "Scout", owner: "Mina Reed",
          output: "Checked 24 items.", full: "All 24 items have a current price and stock available for opening day." },
        { title: "Write product descriptions", status: "Done", agent: "Wren", owner: "Iris Vale",
          output: "Finished all descriptions.", full: "All 24 descriptions include materials, dimensions and care instructions." },
        { title: "Collect product photos", status: "With a person", person: "Leo Bay", owner: "Leo Bay",
          wait: "Studio team to send two photos", output: "22 photos received.", full: "Photos are missing for the linen tote and reed basket." },
        { title: "Publish the collection", status: "Not started", agent: "Pip", owner: "Iris Vale", wait: "Photos and approval" },
      ] }],
  ["Check stock levels", "Flag any item with less than a week of stock.",
    "Three items need a reorder. The linen tote has four days of stock.", "schedule",
    { status: "On", due: "Jan 3 at 8 AM PT · Daily", full: stock, runs: history(stock, "All 24 items had at least a week of stock.") }],
  ["Draft a gift guide", "Suggest five gifts under $50.", "Five gifts selected, including two new arrivals.", "request",
    { status: "On", full: gifts, runs: [["guide", "Dec 30 · Done", "good", gifts]] }],
  ["Refresh the size guide", null, null, "once", { status: "Not started", unassigned: true, noOwner: true }],
  ["Check the returns page", null, "All six links work.", "once",
    { status: "Done", done: "Dec 30 at 4 PM PT", unassigned: true, full: "All six links open the returns policy. Each product page states the 30-day window." }],
  ["Summarize store sales", "Compare weekly sales with the previous week.", "Orders rose 8% last week.", "schedule",
    { status: "Needs help", wait: "Store team to reconnect sales data", full: sales, runs: history(sales, "150 orders. No change from the prior week.", true) }],
  ["Plan a loyalty offer", null, null, "once", { status: "Paused", unassigned: true }],
  ["Review a product photo", "Check color, crop and image quality.", null, "request",
    { status: "Check what happened", unassigned: true, wait: "Studio team to verify delivery" }],
  ["Prepare the winter archive", null, "Saved 16 product descriptions.", "once",
    { status: "With a person", person: "Ari Moss", full: "Saved copy for all 16 winter products. Image exports are still in progress." }],
  ["Find broken links", "Keep product links working.", "Dec 31 · Checked 84 links. All opened.", "schedule",
    { status: "Late", missed: "Jan 1 at 7 AM PT", due: "Jan 2 at 7 AM PT · Daily", channels: ["store"], full: links,
      runs: [...history(links, "All 80 links opened.").slice(2),
        ["Dec 31", "Dec 31 · Done", "good", links], ["Jan 1", "Jan 1 · Missed", "off", "No run recorded."]] }],
];
