import { BlobServiceClient } from "@azure/storage-blob";

const DEFAULT_CONN =
  "DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;";

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const connStr = process.env.AZURE_STORAGE_CONNECTION_STRING || DEFAULT_CONN;
  const corsOrigins = process.env.CORS_ORIGIN || "*";
  const client = BlobServiceClient.fromConnectionString(connStr);

  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await client.getProperties();
      break;
    } catch (err) {
      if (attempt === 30) throw err;
      await sleep(1000);
    }
  }

  await client.setProperties({
    cors: [
      {
        allowedOrigins: corsOrigins,
        allowedMethods: "GET,PUT,OPTIONS,HEAD",
        allowedHeaders: "x-ms-blob-type,content-type,content-encoding",
        exposedHeaders: "*",
        maxAgeInSeconds: 3600,
      },
    ],
  });

  await Promise.all([
    client.getContainerClient("raw").createIfNotExists(),
    client.getContainerClient("processed").createIfNotExists(),
    client.getContainerClient("local-sessions").createIfNotExists(),
  ]);

  console.log("Azurite CORS rules and containers initialized.");
}

void main();
