import { NextResponse } from "next/server";
import { getVapidConfig } from "@/lib/webpush";

export async function GET() {
  try {
    const { publicKey } = await getVapidConfig();
    return NextResponse.json(
      { publicKey },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("Failed to load VAPID public key:", err);
    return NextResponse.json(
      { error: "Push notifications unavailable" },
      { status: 500 }
    );
  }
}
