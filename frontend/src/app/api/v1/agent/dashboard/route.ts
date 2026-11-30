import { NextRequest } from "next/server";
import { handleStaffRead } from "@/lib/server/staff";
export async function GET(request: NextRequest) { return handleStaffRead(request, "dashboard"); }
