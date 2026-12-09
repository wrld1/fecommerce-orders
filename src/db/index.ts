import { drizzle } from "drizzle-orm/node-postgres";
import "dotenv/config";

import { relations } from "./relations.js";

const connectionString = process.env.DATABASE_URL;
if (!connectionString)
  throw new Error("DATABASE_URL is not set (see .env.example)");

export const db = drizzle(connectionString, { relations });
export type Db = typeof db;
/** A transaction handle; functions that take one let callers run several modules' writes atomically. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
