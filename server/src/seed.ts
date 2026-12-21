import { readFile } from "node:fs/promises";
import pg from "pg";

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");

await db.connect();
await db.query(await read("../schema.sql"));

const restaurants = await read("../../data/twiggy_genie_v1/restaurants.json");
const dishes = await read("../../data/twiggy_genie_v1/dishes.json");

await db.query(
  `insert into restaurants
   select * from jsonb_to_recordset($1::jsonb) as r(
     id text, name text, city text, cuisine text, description text,
     lat float8, lng float8, rating real, open_hours text, is_open boolean, price_band int)
   on conflict (id) do nothing`,
  [restaurants]
);

await db.query(
  `insert into dishes
   select * from jsonb_to_recordset($1::jsonb) as d(
     id text, restaurant_id text, name text, veg_type text, jain_friendly boolean,
     spice_level int, allergens text[], price int, prep_minutes int, rating real)
   on conflict (id) do nothing`,
  [dishes]
);

const { rows } = await db.query(
  "select (select count(*) from restaurants) as restaurants, (select count(*) from dishes) as dishes"
);
console.log(rows[0]);
await db.end();
