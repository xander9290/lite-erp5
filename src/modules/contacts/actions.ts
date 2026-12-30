"use server";
import { z } from "zod";
import { action } from "@/core/action";
import { contactSchema } from "./schemas";
import { saveContact as save } from "./service";

export const saveContact = action(
  "contact.write",
  z.object({ id: z.string().nullable(), values: contactSchema, confirmed: z.boolean() }),
  (ctx, { id, values, confirmed }) => save(ctx, id, values, confirmed),
);
