export const customers = [
  "Fern & Finch", "Kite Loom", "Copper Hollow", "Bright Thimble", "Orchid Quay",
  "Linen Harbor", "Field & Fable", "Mosswheel", "Cloudberry Lane", "Pebble Parcel",
  "Indigo Burrow", "Pollen Pier", "Larkspur Goods", "Dawn Apron", "Quiet Oar",
  "Jade Rook", "Woven Brook", "Sumac & Silk", "Violet Basin", "Maple Lantern",
];
export const owners = ["Iris Vale", "Noel Pike", "Mina Reed", "Leo Bay", "Ari Moss"];
export const agents = ["Pip", "Wren", "Poppy", "Scout"];

export const templates = [
  ["Launch the spring collection", "Get all 24 pieces ready for the spring shop opening.",
    "The collection page is ready for review. Two pieces still need photos before the page can go live.",
    "once", { wait: "Studio team to send two photos", channels: ["studio", "store"],
      parts: [["Check stock and prices", "Done"], ["Write product descriptions", "Done"],
        ["Collect product photos", "Waiting"], ["Publish the collection", "Not started"]] }],
  ["Check stock levels", "Flag any item with less than a week of stock.",
    "Three items need a reorder. The linen tote has the shortest supply at four days.",
    "schedule", { due: "Jan 4 at 8 AM PT · Every weekday" }],
  ["Draft a gift guide", "Suggest five gifts under $50.", "Five gifts selected, including two new arrivals.", "request"],
  ["Refresh the size guide", "Make sizing clear before checkout.", null, "once", { unassigned: true }],
  ["Check the returns page", "Verify that the return window matches the policy.",
    "All six links work and the page states the 30-day window.", "once", { done: "Dec 30 at 4 PM PT" }],
  ["Summarize store sales", "Compare weekly sales with the previous week.",
    "Sales rose 8% on 12 more orders.", "schedule", { due: "Jan 4 at 9 AM PT · Every Monday" }],
  ["Plan a loyalty offer", "Give returning shoppers a reason to come back.", null, "once", { off: true, unassigned: true }],
  ["Review a product photo", "Check color, crop and image quality.", null, "request"],
  ["Prepare the winter archive", "Keep past collection pages available for reference.",
    "Saved 16 product descriptions.", "once", { parts: [["Save copy", "Done"], ["Export images", "In progress"]] }],
  ["Find broken links", "Keep product links working.", "Checked 84 links. All opened.", "schedule",
    { due: "Jan 2 at 7 AM PT · Daily", channels: ["store"] }],
];
