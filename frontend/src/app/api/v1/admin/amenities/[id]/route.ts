import type { NextRequest } from "next/server";
import { handleAdmin } from "@/lib/server/admin";

type Context = {
  params: Promise<{
    id: string;
  }>;
};

export async function PATCH(request: NextRequest, context: Context) { return handleAdmin(request, "amenities", (await context.params).id, false); }
export async function DELETE(request: NextRequest, context: Context) { return handleAdmin(request, "amenities", (await context.params).id, false); }
