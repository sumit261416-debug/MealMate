/** Quick picks for "Add a city": rough city centres and a radius that covers the main city. Edit after picking if needed. */
export const INDIA_CITIES: { name: string; state: string; latitude: number; longitude: number; radiusKm: number }[] = [
  { name: "Delhi", state: "Delhi", latitude: 28.6139, longitude: 77.209, radiusKm: 25 },
  { name: "Noida", state: "Uttar Pradesh", latitude: 28.5355, longitude: 77.391, radiusKm: 15 },
  { name: "Greater Noida", state: "Uttar Pradesh", latitude: 28.4744, longitude: 77.504, radiusKm: 12 },
  { name: "Ghaziabad", state: "Uttar Pradesh", latitude: 28.6692, longitude: 77.4538, radiusKm: 12 },
  { name: "Gurugram", state: "Haryana", latitude: 28.4595, longitude: 77.0266, radiusKm: 18 },
  { name: "Faridabad", state: "Haryana", latitude: 28.4089, longitude: 77.3178, radiusKm: 12 },
  { name: "Mumbai", state: "Maharashtra", latitude: 19.076, longitude: 72.8777, radiusKm: 25 },
  { name: "Navi Mumbai", state: "Maharashtra", latitude: 19.033, longitude: 73.0297, radiusKm: 15 },
  { name: "Thane", state: "Maharashtra", latitude: 19.2183, longitude: 72.9781, radiusKm: 12 },
  { name: "Pune", state: "Maharashtra", latitude: 18.5204, longitude: 73.8567, radiusKm: 20 },
  { name: "Nagpur", state: "Maharashtra", latitude: 21.1458, longitude: 79.0882, radiusKm: 15 },
  { name: "Bengaluru", state: "Karnataka", latitude: 12.9716, longitude: 77.5946, radiusKm: 25 },
  { name: "Hyderabad", state: "Telangana", latitude: 17.385, longitude: 78.4867, radiusKm: 25 },
  { name: "Chennai", state: "Tamil Nadu", latitude: 13.0827, longitude: 80.2707, radiusKm: 22 },
  { name: "Coimbatore", state: "Tamil Nadu", latitude: 11.0168, longitude: 76.9558, radiusKm: 15 },
  { name: "Kolkata", state: "West Bengal", latitude: 22.5726, longitude: 88.3639, radiusKm: 20 },
  { name: "Ahmedabad", state: "Gujarat", latitude: 23.0225, longitude: 72.5714, radiusKm: 18 },
  { name: "Surat", state: "Gujarat", latitude: 21.1702, longitude: 72.8311, radiusKm: 15 },
  { name: "Vadodara", state: "Gujarat", latitude: 22.3072, longitude: 73.1812, radiusKm: 12 },
  { name: "Jaipur", state: "Rajasthan", latitude: 26.9124, longitude: 75.7873, radiusKm: 18 },
  { name: "Kota", state: "Rajasthan", latitude: 25.2138, longitude: 75.8648, radiusKm: 12 },
  { name: "Lucknow", state: "Uttar Pradesh", latitude: 26.8467, longitude: 80.9462, radiusKm: 18 },
  { name: "Kanpur", state: "Uttar Pradesh", latitude: 26.4499, longitude: 80.3319, radiusKm: 15 },
  { name: "Chandigarh", state: "Chandigarh", latitude: 30.7333, longitude: 76.7794, radiusKm: 12 },
  { name: "Ludhiana", state: "Punjab", latitude: 30.901, longitude: 75.8573, radiusKm: 12 },
  { name: "Dehradun", state: "Uttarakhand", latitude: 30.3165, longitude: 78.0322, radiusKm: 12 },
  { name: "Indore", state: "Madhya Pradesh", latitude: 22.7196, longitude: 75.8577, radiusKm: 15 },
  { name: "Bhopal", state: "Madhya Pradesh", latitude: 23.2599, longitude: 77.4126, radiusKm: 15 },
  { name: "Patna", state: "Bihar", latitude: 25.5941, longitude: 85.1376, radiusKm: 15 },
  { name: "Bhubaneswar", state: "Odisha", latitude: 20.2961, longitude: 85.8245, radiusKm: 15 },
  { name: "Kochi", state: "Kerala", latitude: 9.9312, longitude: 76.2673, radiusKm: 15 },
  { name: "Visakhapatnam", state: "Andhra Pradesh", latitude: 17.6868, longitude: 83.2185, radiusKm: 15 },
  { name: "Guwahati", state: "Assam", latitude: 26.1445, longitude: 91.7362, radiusKm: 12 },
];

/** Reads "28.62, 77.37" or a Google Maps link (…/@28.62,77.37,15z or ?q=28.62,77.37). */
export function parseLatLng(text: string): { latitude: number; longitude: number } | null {
  const match = text.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (!match) return null;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}
