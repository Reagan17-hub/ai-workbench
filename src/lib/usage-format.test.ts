import { expect, it } from "vitest";
import { SUB2API_MONEY_SCALE } from "@/lib/sub2api";
import { formatUsageAverage, formatUsageCost, formatUsageCount } from "@/lib/usage-format";

it("switches counts to Chinese units with at most one decimal", () => {
  expect([0, 9_999, 10_000, 152_345, 99_999_999, 230_000_000].map(formatUsageCount))
    .toEqual(["0", "9,999", "1万", "15.2万", "1亿", "2.3亿"]);
});

it("preserves decimals for low-frequency daily averages while keeping true zero as 0", () => {
  expect([0, -0, 0.004, -0.004, 1 / 7, 1 / 2, 300, 9_999, 10_000, 152_345].map(formatUsageAverage))
    .toEqual(["0", "0", "< 0.01", "> -0.01", "0.14", "0.5", "300", "9,999", "1万", "15.2万"]);
});

it("keeps zero distinct from small charges and credits while rounding larger amounts", () => {
  expect([0, 1, -1, 1_000_000, 123_456_789, -123_456_789, 23_400 * SUB2API_MONEY_SCALE].map(formatUsageCost))
    .toEqual(["0.00", "< 0.01", "> -0.01", "0.01", "1.23", "-1.23", "2.3万"]);
});
