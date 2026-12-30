import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

interface NominatimAddress {
  road?: string;
  suburb?: string;
  village?: string;
  hamlet?: string;
  neighbourhood?: string;
  city_district?: string;
  subdistrict?: string;
  district?: string;
  city?: string;
  town?: string;
  county?: string;
  municipality?: string;
  state?: string;
  postcode?: string;
  country?: string;
}

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const lat = Number(request.nextUrl.searchParams.get("lat"));
  const lon = Number(request.nextUrl.searchParams.get("lon"));

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return NextResponse.json({ error: "Koordinat tidak valid." }, { status: 400 });
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat.toFixed(6)
    )}&lon=${encodeURIComponent(lon.toFixed(6))}&zoom=16&addressdetails=1&accept-language=id`;

    const res = await fetch(url, {
      headers: {
        "User-Agent": "PresensiOnlineApp/1.0 (field-attendance-report)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(4500),
    });

    if (!res.ok) {
      return NextResponse.json({ location: null });
    }

    const data = (await res.json()) as {
      address?: NominatimAddress;
      display_name?: string;
    };
    const addr = data.address;
    if (!addr) {
      return NextResponse.json({ location: data.display_name || null });
    }

    const area =
      addr.village || addr.suburb || addr.hamlet || addr.neighbourhood || addr.road;
    const district = addr.city_district || addr.subdistrict || addr.district;
    const city = addr.city || addr.town || addr.county || addr.municipality;
    const province = addr.state;

    const parts = [area, district, city, province]
      .filter((v): v is string => Boolean(v && v.trim()))
      .filter((v, i, arr) => arr.indexOf(v) === i);

    const location = parts.length > 0 ? parts.join(", ") : data.display_name || null;
    return NextResponse.json({ location });
  } catch {
    return NextResponse.json({ location: null });
  }
}
