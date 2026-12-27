CREATE TYPE "UserRole" AS ENUM ('customer', 'admin');

ALTER TABLE "User"
ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'customer';
