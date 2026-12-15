import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { CYWEB_CRON } from "../shared/cyweb-cron.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const DEFAULT_TEMPLATE = path.join(ROOT, "wrangler.deploy.template.jsonc");

const REQUIRED = {
  CF_WORKER_NAME: "__CF_WORKER_NAME__",
  CF_PUBLIC_HOSTNAME: "__CF_PUBLIC_HOSTNAME__",
  CF_D1_DATABASE_NAME: "__CF_D1_DATABASE_NAME__",
  CF_D1_DATABASE_ID: "__CF_D1_DATABASE_ID__",
  CF_IDENTITY_SERVICE: "__CF_IDENTITY_SERVICE__",
  CF_IDENTITY_APPLICATION_ID: "__CF_IDENTITY_APPLICATION_ID__",
  CF_IDENTITY_WORKSPACE_ID: "__CF_IDENTITY_WORKSPACE_ID__",
};

function requireValue(env, name) {
  const value = String(env[name] ?? "").trim();
  if (!value) throw new Error(`Missing required deployment variable: ${name}`);
  return value;
}

function validateValues(values) {
  const workerLike = /^[a-z0-9][a-z0-9._-]{1,62}$/i;
  if (!workerLike.test(values.CF_WORKER_NAME)) {
    throw new Error("CF_WORKER_NAME has an invalid format.");
  }
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(values.CF_PUBLIC_HOSTNAME)) {
    throw new Error("CF_PUBLIC_HOSTNAME must be a valid hostname.");
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(values.CF_D1_DATABASE_NAME)) {
    throw new Error("CF_D1_DATABASE_NAME has an invalid format.");
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(values.CF_D1_DATABASE_ID)) {
    throw new Error("CF_D1_DATABASE_ID must be a valid UUID.");
  }
  if (!workerLike.test(values.CF_IDENTITY_SERVICE)) {
    throw new Error("CF_IDENTITY_SERVICE has an invalid format.");
  }
  if (!/^[A-Z0-9][A-Z0-9_-]{1,63}$/.test(values.CF_IDENTITY_APPLICATION_ID)) {
    throw new Error("CF_IDENTITY_APPLICATION_ID has an invalid format.");
  }
  if (
    values.CF_IDENTITY_WORKSPACE_ID.length < 5
    || values.CF_IDENTITY_WORKSPACE_ID.length > 80
    || /[^A-Za-z0-9_-]/.test(values.CF_IDENTITY_WORKSPACE_ID)
  ) {
    throw new Error("CF_IDENTITY_WORKSPACE_ID has an invalid format.");
  }
}

function jsonFragment(value) {
  return JSON.stringify(value).slice(1, -1);
}

export function renderDeployConfig({
  env = process.env,
  templatePath = DEFAULT_TEMPLATE,
  outputPath,
}) {
  if (!outputPath) throw new Error("An output path is required.");
  const values = Object.fromEntries(
    Object.keys(REQUIRED).map((name) => [name, requireValue(env, name)]),
  );
  validateValues(values);

  let rendered = fs.readFileSync(templatePath, "utf8");
  for (const [name, placeholder] of Object.entries(REQUIRED)) {
    if (!rendered.includes(placeholder)) {
      throw new Error(`Template placeholder is missing: ${placeholder}`);
    }
    rendered = rendered.replaceAll(placeholder, jsonFragment(values[name]));
  }
  if (/__CF_[A-Z0-9_]+__/.test(rendered)) {
    throw new Error("Unresolved Cloudflare deployment placeholder remains.");
  }

  const sourceVersion = fs.readFileSync(path.join(ROOT, "VERSION"), "utf8").trim();
  if (!/^\d+\.\d+\.\d+$/.test(sourceVersion)) throw new Error("Invalid source version");
  const consumerVersion = fs.readFileSync(path.join(ROOT, "CYID_CONSUMER_VERSION"), "utf8").trim();
  if (!/^\d+\.\d+\.\d+$/.test(consumerVersion)) throw new Error("Invalid CYID consumer version");
  rendered = rendered.replaceAll("__CYID_CONSUMER_VERSION__", jsonFragment(consumerVersion)).replaceAll("__CYWEB_VERSION__", jsonFragment(sourceVersion));

  const sourceCommit = String(env.CF_SOURCE_COMMIT ?? "").trim();
  if (!/^[0-9a-f]{40}$/.test(sourceCommit)) throw new Error("Invalid or missing CF_SOURCE_COMMIT");
  const provenanceConfig = JSON.parse(rendered);
  provenanceConfig.vars.SOURCE_COMMIT = sourceCommit;
  const usageAccount = String(env.CLOUDFLARE_ACCOUNT_ID ?? "").trim();
  if (usageAccount) provenanceConfig.vars.CF_ACCOUNT_ID = usageAccount;
  rendered = JSON.stringify(provenanceConfig, null, 2) + "\n";

  if (env.CF_BACKUP_ENABLED !== undefined && !["true", "false", ""].includes(env.CF_BACKUP_ENABLED)) throw new Error("Invalid CF_BACKUP_ENABLED");
  if (env.CF_BACKUP_SCHEDULE_ENABLED !== undefined && !["true", "false", ""].includes(env.CF_BACKUP_SCHEDULE_ENABLED)) throw new Error("Invalid CF_BACKUP_SCHEDULE_ENABLED");
  if (env.CF_BACKUP_SCHEDULE_ENABLED === "true" && env.CF_BACKUP_ENABLED !== "true") throw new Error("Backup schedule requires enabled backup");
  if (env.CF_BACKUP_ENABLED === "true") {
    const bucket = requireValue(env, "CF_BACKUP_R2_BUCKET");
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error("Invalid backup R2 bucket");
    const gcsBucket = requireValue(env, "GCS_BUCKET");
    if (!/^[a-z0-9][a-z0-9_-]{1,61}[a-z0-9]$/.test(gcsBucket)) throw new Error("Invalid backup GCS bucket");
    const config = JSON.parse(rendered);
    if (env.CF_RECOVERY_DETACHED === "true") {
      // The provisioner found the bound target used (or none bound): deploy without
      // RECOVERY_DB so the used copy can be deleted. Rehearsal stays unavailable until rotation.
      if (env.CF_RECOVERY_D1_DATABASE_ID || env.CF_RECOVERY_D1_DATABASE_NAME) throw new Error("Invalid isolated recovery target");
    } else {
      const recoveryId = requireValue(env, "CF_RECOVERY_D1_DATABASE_ID"), recoveryName = requireValue(env, "CF_RECOVERY_D1_DATABASE_NAME");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recoveryId)
        || recoveryId.toLowerCase() === values.CF_D1_DATABASE_ID.toLowerCase() || !/^[a-z0-9][a-z0-9_-]{1,62}$/i.test(recoveryName)) throw new Error("Invalid isolated recovery target");
      config.d1_databases.push({ binding: "RECOVERY_DB", database_id: recoveryId, database_name: recoveryName, migrations_dir: "migrations" });
      // Stable per-target namespace for Audit safety checks; does not expose D1 UUID to browser.
      const generationMatch = /-recovery-v([0-9]{8}[a-z0-9]{1,6})$/.exec(recoveryName);
      config.vars.RECOVERY_TARGET_GENERATION = generationMatch ? generationMatch[1] : "legacy";
    }
    config.r2_buckets = [{ binding: "BACKUP_R2", bucket_name: bucket }];
    config.vars.BACKUP_ENABLED = "true";
    config.vars.GCS_BUCKET = gcsBucket;
    config.vars.BACKUP_SCHEDULE_ENABLED = env.CF_BACKUP_SCHEDULE_ENABLED === "true" ? "true" : "false";
    // One cron for everything, the daily backup included (shared/cyweb-cron.ts); the flag above turns the backup on.
    config.triggers = { crons: [CYWEB_CRON] };
    rendered = JSON.stringify(config, null, 2) + "\n";
  } else {
    // One cron for every scheduled job (shared/cyweb-cron.ts); the backup stays off without its opt-in.
    const config = JSON.parse(rendered);
    config.triggers = { crons: [CYWEB_CRON] };
    rendered = JSON.stringify(config, null, 2) + "\n";
  }

  // Optional private named CYInvoice Worker RPC. Keep absent until the
  // original Invoice D1 is migrated, the issuer profile is approved and
  // the runtime recovery feature is deliberately enabled.
  const recoveryService = String(env.CF_CYINVOICE_RECOVERY_SERVICE ?? "").trim();
  if (recoveryService) {
    const workerLike = /^[a-z0-9][a-z0-9._-]{1,62}$/i;
    if (!workerLike.test(recoveryService)
        || recoveryService === values.CF_IDENTITY_SERVICE
        || recoveryService === values.CF_WORKER_NAME)
      throw new Error("Invalid CF_CYINVOICE_RECOVERY_SERVICE");
    const config = JSON.parse(rendered);
    if (config.services?.some(binding => binding.binding === "CYINVOICE_RECOVERY"))
      throw new Error("Duplicate CYINVOICE_RECOVERY binding");
    config.services.push({
      binding: "CYINVOICE_RECOVERY",
      service: recoveryService,
      entrypoint: "CyInvoiceRecoveryEntrypoint",
    });
    rendered = JSON.stringify(config, null, 2) + "\n";
  }

  const hrFilesBucket = String(env.CF_HR_FILES_R2_BUCKET ?? "").trim();
  if(hrFilesBucket){
    if(!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(hrFilesBucket))throw new Error("Invalid CF_HR_FILES_R2_BUCKET");
    const config = JSON.parse(rendered);
    config.r2_buckets = [...(config.r2_buckets ?? []), {binding:"HR_FILES",bucket_name:hrFilesBucket}];
    rendered = JSON.stringify(config,null,2)+"\n";
  }
  // 商品照片（V0.33.47）：獨立於 HR_FILES 的私有 bucket，缺省時不綁定，商品照片上傳回 503。
  const itemFilesBucket = String(env.CF_ITEM_FILES_R2_BUCKET ?? "").trim();
  if(itemFilesBucket){
    if(!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(itemFilesBucket))throw new Error("Invalid CF_ITEM_FILES_R2_BUCKET");
    const config = JSON.parse(rendered);
    config.r2_buckets = [...(config.r2_buckets ?? []), {binding:"ITEM_FILES",bucket_name:itemFilesBucket}];
    rendered = JSON.stringify(config,null,2)+"\n";
  }
  const absoluteOutput = path.resolve(outputPath);
  fs.writeFileSync(absoluteOutput, rendered, { encoding: "utf8", mode: 0o600 });
  return absoluteOutput;
}

function cli() {
  const index = process.argv.indexOf("--output");
  const outputPath = index >= 0 ? process.argv[index + 1] : "";
  if (!outputPath) {
    console.error("Usage: node scripts/render-deploy-config.mjs --output <path>");
    process.exitCode = 2;
    return;
  }
  try {
    const output = renderDeployConfig({ outputPath });
    console.log(`Cloudflare deployment config rendered: ${path.basename(output)}`);
  } catch (error) {
    console.error(
      `Cloudflare deployment config render failed: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli();
}
