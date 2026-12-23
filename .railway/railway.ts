import { defineRailway, github, postgres, project, service } from "railway/iac";

export default defineRailway(() => {
  const database = postgres("Postgres");
  const inbox = service("one-inbox", {
    source: github("Hashir-Ashraf-Awan/one-inbox", { branch: "main" }),
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    healthcheck: "/api/health",
    env: {
      DATABASE_URL: database.env.DATABASE_URL,
      PORT: "3000",
      DEMO_MODE: "true",
      PUBLIC_DEMO: "false",
      COOKIE_SECURE: "true",
      STAFF_EMAIL: "staff@oneinbox.local",
      STAFF_PASSWORD: { generator: "${{secret(24)}}" },
    },
  });

  return project("one-inbox", {
    variables: { ignore: ["one-inbox/GEMINI_API_KEY", "one-inbox/GEMINI_MODEL"] },
    resources: [database, inbox],
  });
});
