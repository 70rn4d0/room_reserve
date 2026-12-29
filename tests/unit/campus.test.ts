import { describe, expect, it } from "vitest";
import { checkCampus, normalizeCampusName, type FtMe } from "@/lib/auth/campus";

const benguerir = { id: 21, name: "Benguerir" };
const khouribga = { id: 16, name: "Khouribga" };
const byName = { campusId: null, campusName: "Benguerir" };

function me(over: Partial<FtMe>): FtMe {
  return { id: 1, login: "jdoe", "active?": true, ...over };
}

describe("campus restriction", () => {
  it("normalizes spellings", () => {
    expect(normalizeCampusName("Ben Guérir")).toBe("benguerir");
    expect(normalizeCampusName("1337 Benguerir")).toBe("1337benguerir");
  });

  it("allows primary Benguerir students", () => {
    const r = checkCampus(me({ campus: [benguerir], campus_users: [{ campus_id: 21, is_primary: true }] }), byName);
    expect(r.ok).toBe(true);
  });

  it("rejects other campuses, even if Benguerir is a secondary campus", () => {
    const r = checkCampus(
      me({ campus: [khouribga, benguerir], campus_users: [{ campus_id: 16, is_primary: true }, { campus_id: 21, is_primary: false }] }),
      byName,
    );
    expect(r).toEqual({ ok: false, code: "campus", reason: expect.stringMatching(/Your campus is Khouribga/) });
  });

  it("matches by id when FT_CAMPUS_ID is set", () => {
    const profile = me({ campus: [{ id: 21, name: "Something else" }], campus_users: [{ campus_id: 21, is_primary: true }] });
    expect(checkCampus(profile, { campusId: 21, campusName: "Benguerir" }).ok).toBe(true);
    expect(checkCampus(profile, { campusId: 99, campusName: "Benguerir" }).ok).toBe(false);
  });

  it("lets nobody in when the configured name has no usable letters", () => {
    const profile = me({ campus: [khouribga], campus_users: [{ campus_id: 16, is_primary: true }] });
    for (const campusName of ["بن جرير", " ", "--"]) expect(checkCampus(profile, { campusId: null, campusName }).ok).toBe(false);
  });

  it("rejects inactive accounts and missing campus data", () => {
    expect(checkCampus(me({ "active?": false, campus: [benguerir] }), byName).ok).toBe(false);
    expect(checkCampus(me({ campus: [] }), byName).ok).toBe(false);
  });

  it("falls back to the only campus when campus_users is missing", () => {
    expect(checkCampus(me({ campus: [benguerir] }), byName).ok).toBe(true);
  });
});
