const { expect } = require("@playwright/test");
const { chooseDropdown } = require("./dropdown.cjs");

function localDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0);
}

async function chooseDate(page, label, value, { time } = {}) {
  const trigger = page.locator(".poll-deadline").filter({ hasText: label }).getByRole("button").first();
  await trigger.click();
  const dialog = page.getByRole("dialog").last();
  const target = localDate(value);
  const year = dialog.getByRole("textbox", { name: "年份", exact: true });
  if (await year.count()) {
    await year.fill(String(target.getFullYear()));
    await chooseDropdown(dialog.getByRole("combobox", { name: "月份", exact: true }), target.getMonth() + 1);
  } else {
    for (let index = 0; index < 24; index += 1) {
      const current = await dialog.locator(".poll-deadline__month > span").innerText();
      const match = /^(\d{4})年(\d{1,2})月$/.exec(current);
      if (!match) throw new Error(`无法读取日历月份：${current}`);
      const difference = (target.getFullYear() - Number(match[1])) * 12 + target.getMonth() + 1 - Number(match[2]);
      if (!difference) break;
      await dialog.getByRole("button", { name: difference < 0 ? "上个月" : "下个月", exact: true }).click();
    }
    await expect(dialog.locator(".poll-deadline__month > span")).toHaveText(`${target.getFullYear()}年${target.getMonth() + 1}月`);
  }
  const targetDay = dialog.locator(`button.poll-deadline__day:not([data-outside="true"])`).filter({ hasText: new RegExp(`^${target.getDate()}$`) }).first();
  await targetDay.click();
  if (time) {
    const [hour, minute] = time.split(":");
    await dialog.getByRole("textbox", { name: "小时", exact: true }).fill(hour);
    await dialog.getByRole("textbox", { name: "分钟", exact: true }).fill(minute);
  }
  await dialog.getByRole("button", { name: "确定", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(trigger).not.toHaveText(`选择${label}`);
}

module.exports = { chooseDate };
