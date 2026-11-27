CREATE TABLE "device_pairings" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "inviteHash" TEXT NOT NULL,
  "claimHash" TEXT,
  "deviceName" TEXT,
  "status" TEXT NOT NULL DEFAULT 'INVITED',
  "userId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "device_pairings_inviteHash_key" ON "device_pairings"("inviteHash");
CREATE UNIQUE INDEX "device_pairings_claimHash_key" ON "device_pairings"("claimHash");
