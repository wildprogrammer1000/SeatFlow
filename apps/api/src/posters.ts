import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import sharp from "sharp";

const cdn = "https://storage.seungjuh.com";
const prefix =
  process.env.POSTER_ENV === "production" ? "seatflow" : "seatflow-local";
const directory = prefix + "/posters/";
const invalid = () =>
  new BadRequestException(
    "500KB 이하의 JPG, PNG 또는 WebP 이미지를 선택하세요.",
  );
let client: S3Client | undefined;

function storage() {
  const accessKeyId = process.env.POSTER_S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.POSTER_S3_SECRET_ACCESS_KEY;
  // Never fall back to the developer's default AWS credentials.
  if (!accessKeyId || !secretAccessKey)
    throw new ServiceUnavailableException("포스터 저장소 설정을 확인하세요.");
  return (client ??= new S3Client({
    region: "ap-northeast-2",
    credentials: { accessKeyId, secretAccessKey },
    maxAttempts: 2,
    requestHandler: {
      connectionTimeout: 3000,
      requestTimeout: 10000,
      throwOnRequestTimeout: true,
    },
  }));
}

export async function uploadPoster(input: string) {
  const match = /^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/]+=*)$/.exec(
    input,
  );
  if (!match) throw invalid();
  const bytes = Buffer.from(match[2]!, "base64");
  if (bytes.length > 512000 || bytes.toString("base64") !== match[2])
    throw invalid();
  const format = match[1]!;
  try {
    const image = sharp(bytes, {
      limitInputPixels: 16000000,
      failOn: "warning",
    });
    if ((await image.metadata()).format !== format) throw invalid();
    await image.stats();
  } catch {
    throw invalid();
  }
  const hash = createHash("sha256").update(bytes).digest("hex");
  const key = directory + hash + "." + (format === "jpeg" ? "jpg" : format);
  const s3 = storage();
  try {
    await s3.send(
      new PutObjectCommand({
        Bucket: "seungjuh",
        Key: key,
        Body: bytes,
        ContentType: "image/" + format,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
  } catch {
    throw new ServiceUnavailableException(
      "포스터 업로드에 실패했습니다. 잠시 후 다시 시도하세요.",
    );
  }
  return cdn + "/" + key;
}
