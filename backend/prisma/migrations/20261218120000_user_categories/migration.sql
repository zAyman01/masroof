-- User-owned categories: seeded rows keep user_id NULL, a profile's own rows point at it.
ALTER TABLE "categories"
  ADD COLUMN "user_id" INTEGER,
  ADD COLUMN "archived" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "categories_user_idx" ON "categories"("user_id");

ALTER TABLE "categories"
  ADD CONSTRAINT "categories_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
