/** Fixed demo identities used until users come from the main Venduo platform. */

export type Role = "brand" | "venduo";

export type CurrentUser = {
  role: Role;
  userExternalId: string;
  displayName: string;
  displayNameAr: string;
  /** Set for brand users only. */
  brandExternalId: string | null;
  brandName: string | null;
  brandNameAr: string | null;
};

export const DEMO_USERS: Record<Role, CurrentUser> = {
  brand: {
    role: "brand",
    userExternalId: "demo-user-nour",
    displayName: "Nour",
    displayNameAr: "نور",
    brandExternalId: "demo-brand-nour-studio",
    brandName: "Nour Studio",
    brandNameAr: "استوديو نور",
  },
  venduo: {
    role: "venduo",
    userExternalId: "demo-venduo-ops",
    displayName: "Venduo team",
    displayNameAr: "فريق فيندو",
    brandExternalId: null,
    brandName: null,
    brandNameAr: null,
  },
};
