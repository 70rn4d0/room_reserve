import { describe, expect, it } from "vitest";
import { parseLoginList } from "@/lib/auth/login-list";

describe("ADMIN_LOGINS / STAFF_LOGINS", () => {
  it("accepts several logins with commas, spaces, semicolons and @", () => {
    expect(parseLoginList("aech-chi, JDoe;@salma  bocal,,")).toEqual({ logins: ["aech-chi", "jdoe", "salma", "bocal"], invalid: [] });
  });

  it("ignores duplicates and empty values", () => {
    expect(parseLoginList(" a1,a1 ,A1 ").logins).toEqual(["a1"]);
    expect(parseLoginList(undefined).logins).toEqual([]);
    expect(parseLoginList("").logins).toEqual([]);
  });

  it("never grants a role to something that is not a 42 login", () => {
    expect(parseLoginList("good-one, bad_login, x, <script>, waytoolongloginnamefor42")).toEqual({
      logins: ["good-one"],
      invalid: ["bad_login", "x", "<script>", "waytoolongloginnamefor42"],
    });
  });
});
