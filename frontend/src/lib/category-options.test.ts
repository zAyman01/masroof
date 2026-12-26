import { describe, expect, it } from "vitest";
import { categoryForType, type CategoryOption } from "./category-options";

function category(key: string, kind: CategoryOption["kind"], archived = false): CategoryOption {
  return { id: 1, key, kind, archived, custom: false, nameAr: key, nameEn: key, nature: "variable" };
}

describe("category selection for an entry type", () => {
  const categories = [category("salary", "income", true), category("bonus", "income"), category("other", "expense")];

  it("keeps a matching existing category even when archived", () => {
    expect(categoryForType(categories, "income", "salary")).toBe("salary");
  });

  it("selects an active category when changing type", () => {
    expect(categoryForType(categories, "income", "other")).toBe("bonus");
    expect(categoryForType(categories, "expense", "bonus")).toBe("other");
  });

  it("does not select an archived category for a new entry", () => {
    expect(categoryForType([categories[0]], "income")).toBe("");
  });
});
