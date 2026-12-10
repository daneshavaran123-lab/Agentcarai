import { test } from "node:test";
import assert from "node:assert/strict";
import { compareFacts, prefsOf, rankCars, type RankCar } from "./suggest";
import type { CarSpec } from "../specs";

const car = (id: number, brand: string, model: string, o: Partial<RankCar>): RankCar => ({
  id, code: `C${id}`, brand, model, trim: null, year: 1403, color: "سفید", mileage_km: 10000, gearbox: "دنده‌ای",
  fuel: "بنزینی", body_type: "سدان", condition: "کارکرده", price_toman: 1_000_000_000, negotiable: false,
  installment: false, status: "available", ...o,
});
const spec = (o: Partial<CarSpec>): CarSpec => ({
  id: 0, brand: "", model: "", trim: null, engine: null, fuel_city: null, fuel_combined: null, maintenance: null,
  maintenance_note: null, parts: null, resale: null, features: null, safety: null, pros: null, cons: null,
  suitable_for: null, source_note: null, ...o,
});

const cars = [
  car(1, "پژو", "۲۰۶", { body_type: "هاچبک", price_toman: 780_000_000, year: 1401, mileage_km: 45000 }),
  car(2, "پژو", "پارس", { price_toman: 950_000_000, year: 1402 }),
  car(3, "کرمان موتور", "جک S5", { body_type: "شاسی‌بلند", gearbox: "اتوماتیک", price_toman: 1_450_000_000, year: 1401 }),
  car(4, "ایران خودرو", "تارا", { gearbox: "اتوماتیک", price_toman: 1_490_000_000 }),
  car(5, "سایپا", "پراید", { fuel: "دوگانه‌سوز", price_toman: 390_000_000, year: 1398, mileage_km: 120000 }),
];
const specs = new Map<number, CarSpec>([
  [1, spec({ fuel_combined: 7, maintenance: "low", parts: "easy", resale: "high" })],
  [2, spec({ fuel_combined: 8.3, maintenance: "low", parts: "easy", resale: "high" })],
  [3, spec({ fuel_combined: 10, maintenance: "medium", parts: "medium", resale: "medium" })],
  [4, spec({ fuel_combined: 8, maintenance: "medium", parts: "medium", resale: "high" })],
  [5, spec({ fuel_combined: 7, maintenance: "low", parts: "easy", resale: "high" })],
]);

test("اولویت‌ها از حرف مشتری", () => {
  const p = prefsOf("برای خانواده، کم‌مصرف باشه و زود فروش بره");
  assert.ok(p.has("family") && p.has("economy") && p.has("resale"));
  assert.ok(prefsOf("برای کار تاکسی اینترنتی").has("work"));
});

test("پیشنهاد: داخل بودجه، مدل‌های متفاوت، با دلیل", () => {
  const r = rankCars(cars, specs, { budget_max: 1_500_000_000, usage: "خانوادگی" }, 1405);
  assert.equal(r.length, 3);
  assert.equal(new Set(r.map((x) => x.car.model)).size, 3);
  assert.ok(r.every((x) => x.car.price_toman! <= 1_500_000_000));
  assert.ok(r.every((x) => x.reasons[0] === "داخل بودجه‌ی شما"));
  // هاچبک ۲۰۶ برای خانواده جزو سه پیشنهاد اول نیست
  assert.ok(!r.some((x) => x.car.id === 1));
});

test("پیشنهاد برای کار: دوگانه‌سوز و کم‌هزینه بالاتر می‌آید", () => {
  const r = rankCars(cars, specs, { budget_max: 1_000_000_000, usage: "کار و تاکسی اینترنتی" }, 1405);
  assert.equal(r[0].car.id, 5);
  assert.ok(r[0].reasons.some((x) => x.includes("دوگانه‌سوز")));
});

test("دلیل‌ها فقط از داده‌ی ثبت‌شده", () => {
  const r = rankCars([car(9, "برند", "بی‌مشخصات", {})], new Map(), { budget_max: 1_200_000_000, priorities: "کم‌مصرف" }, 1405);
  assert.ok(!r[0].reasons.some((x) => x.includes("مصرف")));
});

test("مقایسه: تفاوت قیمت، مصرف و نگهداری", () => {
  const f = compareFacts([cars[1], cars[2]], specs);
  assert.ok(f.some((x) => x.includes("ارزان‌تر") && x.includes("پانصد میلیون")), f.join("\n"));
  assert.ok(f.some((x) => x.includes("کم‌مصرف‌تر")));
  assert.ok(f.some((x) => x.startsWith("هزینه‌ی نگهداری")));
  assert.ok(f.some((x) => x.startsWith("گیربکس")));
});

test("مقایسه: سال و کارکرد با نام خودروی طرف مقایسه", () => {
  const two = compareFacts([cars[1], cars[0]], specs);
  assert.ok(two.some((x) => x.includes("پژو پارس نوتر از پژو ۲۰۶ است")), two.join("\n"));
  assert.ok(two.some((x) => x.includes("پژو پارس کارکرد کمتری از پژو ۲۰۶ دارد (۱۰ هزار کیلومتر در برابر ۴۵ هزار کیلومتر)")), two.join("\n"));
  const three = compareFacts([cars[3], cars[1], cars[0]], specs);
  assert.ok(three.some((x) => x.startsWith("سال ساخت:") && x.includes("پژو ۲۰۶ مدل ۱۴۰۱")), three.join("\n"));
  assert.ok(three.some((x) => x.startsWith("کارکرد:")), three.join("\n"));
});
