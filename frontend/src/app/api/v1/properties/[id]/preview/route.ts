import { NextRequest } from "next/server";
import { handleStaffRead } from "@/lib/server/staff";

export async function GET(request: NextRequest, context: {
  params: Promise<{
    id: string;
  }>;
}) { return handleStaffRead(request, "preview", (await context.params).id); }
