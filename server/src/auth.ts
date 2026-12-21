import { Router, type Request, type Response, type NextFunction } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { db } from "./db.js";

const SECRET = process.env.JWT_SECRET ?? "";
if (SECRET.length < 32) throw new Error("JWT_SECRET must be at least 32 characters");

const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
const ALIASES: Record<string, string> = { peanuts: "peanut", tree_nuts: "tree_nut", eggs: "egg" };

// Unknown allergens are rejected, so a typo can never silently disable a safety check.
const allergen = z.preprocess((v) => {
  if (typeof v !== "string") return v;
  const key = v.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return ALIASES[key] ?? key;
}, z.enum(ALLERGENS));

const profile = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(allergen).default([]),
  city: z.string().min(1),
  budget: z.number().int().positive().default(500),
  address: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

const credentials = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(8).max(72) });
const signup = profile.extend(credentials.shape).extend({ address: z.string().min(3) });

async function createUser(p: z.infer<typeof profile>, email: string | null, hash: string | null) {
  // City centre = average restaurant location, used when the user gives no coordinates.
  const { rows: [city] } = await db.query(
    `select city, avg(lat) as lat, avg(lng) as lng from restaurants
     where lower(city) = lower($1) group by city`,
    [p.city]
  );
  if (!city) return null;
  const { rows: [user] } = await db.query(
    `insert into users (email, password_hash, diet, allergens, city, address, lat, lng, budget)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [email, hash, p.diet, p.allergens, city.city, p.address ?? null, p.lat ?? city.lat, p.lng ?? city.lng, p.budget]
  );
  return user.id as number;
}

const sign = (userId: number) => jwt.sign({}, SECRET, { subject: String(userId), expiresIn: "30d" });

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  let id: number;
  try {
    id = Number((jwt.verify(token ?? "", SECRET, { algorithms: ["HS256"] }) as jwt.JwtPayload).sub);
  } catch {
    return void res.status(401).json({ error: "invalid or missing token" });
  }
  const { rows: [user] } = await db.query(
    "select id, email, diet, allergens, city, address, lat, lng, budget from users where id = $1",
    [id]
  );
  if (!user) return void res.status(401).json({ error: "unknown user" });
  res.locals.user = user;
  next();
}

export const auth = Router();

auth.post("/eval/token", async (req, res) => {
  const body = profile.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: body.error.issues });
  const id = await createUser(body.data, null, null);
  if (!id) return void res.status(400).json({ error: "unknown city" });
  res.json({ token: sign(id) });
});

auth.post("/auth/signup", async (req, res) => {
  const body = signup.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: body.error.issues });
  const { email, password, ...rest } = body.data;
  try {
    const id = await createUser(rest, email, await bcrypt.hash(password, 10));
    if (!id) return void res.status(400).json({ error: "unknown city" });
    res.status(201).json({ token: sign(id) });
  } catch (err) {
    if ((err as { code?: string }).code !== "23505") throw err;
    res.status(409).json({ error: "email already registered" });
  }
});

auth.post("/auth/login", async (req, res) => {
  const body = credentials.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: "invalid email or password" });
  const { rows: [user] } = await db.query("select id, password_hash from users where email = $1", [body.data.email]);
  if (!user || !(await bcrypt.compare(body.data.password, user.password_hash)))
    return void res.status(401).json({ error: "invalid email or password" });
  res.json({ token: sign(user.id) });
});

auth.get("/me", requireUser, (_req, res) => void res.json(res.locals.user));
