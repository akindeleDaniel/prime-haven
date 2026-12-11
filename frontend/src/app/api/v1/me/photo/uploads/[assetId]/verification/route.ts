import { NextRequest } from "next/server";
import { handleAuth } from "@/lib/server/auth";
export async function POST(request: NextRequest, context: { params: Promise<{ assetId: string }> }) {
  const { assetId } = await context.params;
  return handleAuth(request, "photo-verify", assetId);
}
