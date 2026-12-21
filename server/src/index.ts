import express from "express";
import pg from "pg";

const app = express();
app.use(express.json());

export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });

app.get("/health", async (_req, res) => {
  const { rows } = await db.query("select now()");
  res.json({ ok: true, time: rows[0].now });
});

app.listen(process.env.PORT ?? 4000, () => console.log("server up"));