import express from "express";
import { db } from "./db.js";
import { auth } from "./auth.js";

const app = express();
app.use(express.json());

app.get("/health", async (_req, res) => {
  const { rows } = await db.query("select now()");
  res.json({ ok: true, time: rows[0].now });
});

app.use("/api", auth);

app.listen(process.env.PORT ?? 4000, () => console.log("server up"));
