/** @param {import('@playwright/test').Locator} trigger */
async function openDropdown(trigger) {
  trigger = trigger.and(trigger.page().getByRole("combobox"));
  await trigger.click();
  const listId = await trigger.getAttribute("aria-controls");
  return trigger.page().getByRole("listbox").and(trigger.page().locator(`[id=${JSON.stringify(listId)}]`));
}

/**
 * @param {import('@playwright/test').Locator} trigger
 * @param {string | number | { label: string } | { index: number }} choice
 */
async function chooseDropdown(trigger, choice) {
  const list = await openDropdown(trigger);
  if (typeof choice !== "object") {
    await list.locator(`[role="option"][data-value=${JSON.stringify(String(choice))}]`).click();
  } else if ("label" in choice) {
    await list.getByRole("option", { name: choice.label, exact: true }).click();
  } else {
    await list.getByRole("option").nth(choice.index).click();
  }
}

exports.openDropdown = openDropdown;
exports.chooseDropdown = chooseDropdown;
