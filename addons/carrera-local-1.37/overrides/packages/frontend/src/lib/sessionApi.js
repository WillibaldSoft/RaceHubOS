export * from "@base";
import { getReferenceData as baseReferences, getData } from "@base";

export async function getReferenceData() {
  const data = await baseReferences();
  if (data.cars?.length === 50) {
    const cars = await getData("/api/cars?limit=1000");
    if (cars) return { ...data, cars };
  }
  return data;
}
