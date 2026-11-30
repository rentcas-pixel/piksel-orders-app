import { describe, expect, it } from "vitest";
import { nextSequentialInvoiceId, shortOrderNumber } from "./short-order-number";

describe("shortOrderNumber", () => {
  it("palieka trumpą numerį", () => {
    expect(shortOrderNumber("5354")).toBe("5354");
    expect(shortOrderNumber("U-1990")).toBe("1990");
  });

  it("ilgą laiko žymą trumpina iki paskutinių 4 skaitmenų", () => {
    expect(shortOrderNumber("1794414118578")).toBe("8578");
    expect(shortOrderNumber("test-1794415439839")).toBe("9839");
    expect(shortOrderNumber("1794231950868")).toBe("0868");
  });

  it("tuščią grąžina tuščią", () => {
    expect(shortOrderNumber("")).toBe("");
    expect(shortOrderNumber(null)).toBe("");
  });
});

describe("nextSequentialInvoiceId", () => {
  it("pradeda nuo 7001, seni trumpi numeriai eilės nestumia", () => {
    expect(nextSequentialInvoiceId(["5354", "2893", "1990"])).toBe("7001");
    expect(nextSequentialInvoiceId([])).toBe("7001");
  });

  it("laiko žymos eilės nestumia", () => {
    expect(nextSequentialInvoiceId(["1794415439839", "5354", "1794414118578"])).toBe("7001");
  });

  it("jau užimtą 7001 praleidžia", () => {
    expect(nextSequentialInvoiceId(["7001", "1794415439839"])).toBe("7002");
    expect(nextSequentialInvoiceId(["7001", "7002"])).toBe("7003");
  });
});
