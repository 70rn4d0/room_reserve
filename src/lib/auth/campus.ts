// Who is allowed in: only active 42 users whose PRIMARY campus is the
// configured one (1337 Benguerir by default). Pure, so it is unit-tested.

export type FtCampus = { id: number; name: string };
export type FtCampusUser = { campus_id: number; is_primary: boolean };

/** The parts of GET /v2/me we rely on. Unknown fields are ignored. */
export type FtMe = {
  id: number;
  login: string;
  email?: string | null;
  displayname?: string | null;
  usual_full_name?: string | null;
  image?: { link?: string | null; versions?: { medium?: string | null; small?: string | null } | null } | null;
  "staff?"?: boolean;
  "active?"?: boolean;
  campus?: FtCampus[];
  campus_users?: FtCampusUser[];
};

export type CampusRule = { campusId: number | null; campusName: string };

export type CampusCheck = { ok: true; campus: FtCampus } | { ok: false; code: "inactive" | "nocampus" | "campus"; reason: string };

/** "Ben Guérir" → "benguerir" */
export function normalizeCampusName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function primaryCampus(me: FtMe): FtCampus | null {
  const campuses = me.campus ?? [];
  const primaryId = me.campus_users?.find((c) => c.is_primary)?.campus_id;
  if (primaryId !== undefined) return campuses.find((c) => c.id === primaryId) ?? null;
  return campuses.length === 1 ? campuses[0] : null;
}

export function checkCampus(me: FtMe, rule: CampusRule): CampusCheck {
  if (me["active?"] === false) return { ok: false, code: "inactive", reason: "Your 42 account is not active." };
  const campus = primaryCampus(me);
  if (!campus) return { ok: false, code: "nocampus", reason: "We could not find your primary campus on your 42 profile." };
  const wanted = normalizeCampusName(rule.campusName);
  // An empty name (e.g. FT_CAMPUS_NAME in Arabic letters) is part of every name: let nobody in instead.
  const matches = rule.campusId !== null ? campus.id === rule.campusId : wanted !== "" && normalizeCampusName(campus.name).includes(wanted);
  if (!matches) return { ok: false, code: "campus", reason: `This platform is only for 1337 ${rule.campusName} students. Your campus is ${campus.name}.` };
  return { ok: true, campus };
}
