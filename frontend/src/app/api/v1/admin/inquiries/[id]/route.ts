import type { NextRequest } from "next/server";
import { handleInquiries } from "@/lib/server/inquiries";

type Context = {
  params: Promise<{
    id: string;
  }>;
};

export async function DELETE(request: NextRequest, context: Context) { return handleInquiries(request, "delete", (await context.params).id); }
