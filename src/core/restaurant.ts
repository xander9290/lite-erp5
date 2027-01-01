import "server-only";
import { cache } from "react";
import { db } from "./db";

/** La empresa tiene una caja de restaurante: se muestra lo que solo ellas usan. */
export const hasRestaurant = cache(
  async (companyId: string) =>
    (await db.register.count({ where: { companyId, mode: "RESTAURANT", active: true } })) > 0,
);
