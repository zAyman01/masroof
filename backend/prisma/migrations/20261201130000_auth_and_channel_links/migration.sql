-- CreateEnum
CREATE TYPE "Channel" AS ENUM ('telegram', 'webpush', 'expo');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "auth_id" UUID;

-- CreateTable
CREATE TABLE "channel_links" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "channel" "Channel" NOT NULL,
    "address" TEXT NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "channel_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channel_links_user_id_idx" ON "channel_links"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "channel_links_channel_address_key" ON "channel_links"("channel", "address");

-- CreateIndex
CREATE UNIQUE INDEX "users_auth_id_key" ON "users"("auth_id");

-- AddForeignKey
ALTER TABLE "channel_links" ADD CONSTRAINT "channel_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

