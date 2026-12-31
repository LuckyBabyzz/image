
const express = require("express");
const multer = require("multer");
const crypto = require("crypto");
const { createClient } = require("@supabase/supabase-js");

const app = express();
app.use(express.json({ limit: "2mb" }));

const {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  ADMIN_PASSWORD,
  TOKEN_SECRET
} = process.env;

const BUCKET = "image-library";

const supabase = createClient(
  SUPABASE_URL || "",
  SUPABASE_SERVICE_ROLE_KEY || ""
);

const MIME_BY_EXTENSION = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif"
};

const EXTENSION_BY_MIME = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif"
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 12 * 1024 * 1024
  },
  fileFilter: (_req, file, cb) => {
    if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.mimetype)) {
      return cb(
        new Error(
          "PNG, JPG, WEBP, GIF, AVIF 이미지 파일만 업로드할 수 있습니다."
        )
      );
    }

    cb(null, true);
  }
});

function sign(value) {
  return crypto
    .createHmac("sha256", TOKEN_SECRET || "missing-secret")
    .update(value)
    .digest("hex");
}

function makeToken() {
  const payload = String(
    Date.now() + 1000 * 60 * 60 * 24 * 7
  );

  return payload + "." + sign(payload);
}

function isAdmin(req) {
  const token = (req.headers.authorization || "")
    .replace(/^Bearer\s+/i, "");

  const parts = token.split(".");

  if (parts.length !== 2 || !TOKEN_SECRET) {
    return false;
  }

  const expected = sign(parts[0]);
  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);

  if (
    a.length !== b.length ||
    !crypto.timingSafeEqual(a, b)
  ) {
    return false;
  }

  return Number(parts[0]) > Date.now();
}

function adminOnly(req, res, next) {
  if (!isAdmin(req)) {
    return res.status(401).json({
      error: "관리자 인증이 필요합니다."
    });
  }

  next();
}

function validInteger(value, min, max) {
  const number = Number(value);

  return (
    Number.isInteger(number) &&
    number >= min &&
    number <= max
  );
}

function validOpacity(value) {
  const number = Number(value);

  return (
    Number.isFinite(number) &&
    number >= 0 &&
    number <= 1
  );
}

// URL 확장자로 이미지 형식 확인
function getMimeTypeFromUrl(url) {
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname;
    const extension = pathname
      .split(".")
      .pop()
      .toLowerCase();

    return MIME_BY_EXTENSION[extension] || null;
  } catch {
    return null;
  }
}

// 서버 상태 확인
app.get("/api/health", (_req, res) => {
  const configured = !!(
    SUPABASE_URL &&
    SUPABASE_SERVICE_ROLE_KEY &&
    ADMIN_PASSWORD &&
    TOKEN_SECRET
  );

  res.json({
    ok: true,
    configured
  });
});

// 관리자 로그인
app.post("/api/login", (req, res) => {
  if (!ADMIN_PASSWORD || !TOKEN_SECRET) {
    return res.status(500).json({
      error: "서버 관리자 설정이 완료되지 않았습니다."
    });
  }

  const password = String(req.body.password || "");

  const a = Buffer.from(password);
  const b = Buffer.from(ADMIN_PASSWORD);

  if (
    a.length !== b.length ||
    !crypto.timingSafeEqual(a, b)
  ) {
    return res.status(401).json({
      error: "비밀번호가 올바르지 않습니다."
    });
  }

  res.json({
    token: makeToken()
  });
});

// 이미지 목록
app.get("/api/images", async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("images")
      .select("*")
      .order("created_at", {
        ascending: false
      });

    if (error) throw error;

    res.json({
      images: data || []
    });
  } catch (e) {
    console.error("Image list error:", e);

    res.status(500).json({
      error:
        "이미지 목록을 불러오지 못했습니다. Supabase 설정을 확인해 주세요."
    });
  }
});

// 이미지 등록
app.post(
  "/api/images",
  adminOnly,
  upload.single("file"),
  async (req, res) => {
    let storagePath = null;

    try {
      const title = String(req.body.title || "")
        .trim()
        .slice(0, 100);

      const category = String(req.body.category || "기타")
        .trim()
        .slice(0, 40);

      const note = String(req.body.note || "")
        .trim()
        .slice(0, 300);

      // 이미지 번호
      const rawImageNumber = String(
        req.body.image_number ?? ""
      ).trim();

      let imageNumber = null;

      if (rawImageNumber !== "") {
        if (!validInteger(rawImageNumber, 0, 2147483647)) {
          return res.status(400).json({
            error: "이미지 번호는 0 이상의 정수로 입력해 주세요."
          });
        }

        imageNumber = Number(rawImageNumber);
      }

      if (!title) {
        return res.status(400).json({
          error: "이미지 이름을 입력해 주세요."
        });
      }

      let imageUrl = "";
      let mimeType = null;
      let sourceType = "url";

      // 파일 직접 업로드
      if (req.file) {
        const extension =
          EXTENSION_BY_MIME[req.file.mimetype];

        if (!extension) {
          return res.status(400).json({
            error: "지원하지 않는 이미지 형식입니다."
          });
        }

        mimeType = req.file.mimetype;

        storagePath =
          `${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${extension}`;

        const { error: uploadError } = await supabase
          .storage
          .from(BUCKET)
          .upload(storagePath, req.file.buffer, {
            contentType: mimeType,
            upsert: false
          });

        if (uploadError) {
          throw uploadError;
        }

        const { data } = supabase
          .storage
          .from(BUCKET)
          .getPublicUrl(storagePath);

        imageUrl = data.publicUrl;
        sourceType = "upload";
      } else {
        // 외부 이미지 URL 등록
        imageUrl = String(req.body.url || "").trim();

        let parsed;

        try {
          parsed = new URL(imageUrl);
        } catch {
          return res.status(400).json({
            error: "올바른 이미지 URL을 입력해 주세요."
          });
        }

        if (
          !["http:", "https:"].includes(parsed.protocol)
        ) {
          return res.status(400).json({
            error: "HTTP 또는 HTTPS 주소만 사용할 수 있습니다."
          });
        }

        mimeType = getMimeTypeFromUrl(imageUrl);
      }

      // Supabase 데이터베이스 저장
      const { data, error } = await supabase
        .from("images")
        .insert([
          {
            title,
            category,
            note,
            image_url: imageUrl,
            storage_path: storagePath,
            source_type: sourceType,
            image_number: imageNumber,
            mime_type: mimeType
          }
        ])
        .select()
        .single();

      if (error) {
        if (storagePath) {
          await supabase
            .storage
            .from(BUCKET)
            .remove([storagePath]);
        }

        throw error;
      }

      res.json({
        image: data
      });
    } catch (e) {
      console.error("Image upload error:", e);

      if (storagePath) {
        await supabase
          .storage
          .from(BUCKET)
          .remove([storagePath]);
      }

      res.status(500).json({
        error: e.message || "이미지 등록에 실패했습니다."
      });
    }
  }
);

// 방송용 URL 설정 저장 및 생성
app.post("/api/overlays", adminOnly, async (req, res) => {
  try {
    const imageId = Number(req.body.image_id);
    const width = Number(req.body.width);
    const height = Number(req.body.height);
    const opacity = Number(req.body.opacity);
    const positionX = Number(req.body.position_x);
    const positionY = Number(req.body.position_y);

    const keepAspectRatio =
      req.body.keep_aspect_ratio !== false;

    if (!validInteger(imageId, 1, 2147483647)) {
      return res.status(400).json({
        error: "이미지 정보가 올바르지 않습니다."
      });
    }

    if (!validInteger(width, 50, 3840)) {
      return res.status(400).json({
        error: "가로 크기는 50~3840px로 설정해 주세요."
      });
    }

    if (!validInteger(height, 50, 2160)) {
      return res.status(400).json({
        error: "세로 크기는 50~2160px로 설정해 주세요."
      });
    }

    if (!validOpacity(opacity)) {
      return res.status(400).json({
        error: "투명도 설정이 올바르지 않습니다."
      });
    }

    if (
      !validInteger(positionX, 0, 100) ||
      !validInteger(positionY, 0, 100)
    ) {
      return res.status(400).json({
        error: "위치 설정이 올바르지 않습니다."
      });
    }

    const { data: image, error: imageError } =
      await supabase
        .from("images")
        .select("id")
        .eq("id", imageId)
        .single();

    if (imageError || !image) {
      return res.status(404).json({
        error: "이미지를 찾을 수 없습니다."
      });
    }

    const { data: existing } = await supabase
      .from("image_overlays")
      .select("public_token")
      .eq("image_id", imageId)
      .maybeSingle();

    const publicToken =
      existing?.public_token ||
      crypto.randomBytes(24).toString("hex");

    const { data: overlay, error } = await supabase
      .from("image_overlays")
      .upsert(
        {
          image_id: imageId,
          public_token: publicToken,
          width,
          height,
          opacity,
          keep_aspect_ratio: keepAspectRatio,
          position_x: positionX,
          position_y: positionY,
          updated_at: new Date().toISOString()
        },
        {
          onConflict: "image_id"
        }
      )
      .select()
      .single();

    if (error) throw error;

    res.json({
      overlay
    });
  } catch (e) {
    console.error("Overlay save error:", e);

    res.status(500).json({
      error:
        e.message || "방송용 설정 저장에 실패했습니다."
    });
  }
});

// 공개 방송용 URL에서 설정과 이미지 정보 가져오기
app.get("/api/overlays/:token", async (req, res) => {
  try {
    const publicToken = String(
      req.params.token || ""
    );

    if (!/^[a-f0-9]{48}$/i.test(publicToken)) {
      return res.status(404).json({
        error: "유효하지 않은 방송용 주소입니다."
      });
    }

    const { data: overlay, error: overlayError } =
      await supabase
        .from("image_overlays")
        .select("*")
        .eq("public_token", publicToken)
        .single();

    if (overlayError || !overlay) {
      return res.status(404).json({
        error: "방송용 설정을 찾을 수 없습니다."
      });
    }

    const { data: image, error: imageError } =
      await supabase
        .from("images")
        .select("id, title, image_url, mime_type")
        .eq("id", overlay.image_id)
        .single();

    if (imageError || !image) {
      return res.status(404).json({
        error: "이미지를 찾을 수 없습니다."
      });
    }

    res.json({
      overlay,
      image
    });
  } catch (e) {
    console.error("Overlay read error:", e);

    res.status(500).json({
      error: "방송용 이미지를 불러오지 못했습니다."
    });
  }
});

// 이미지 삭제
app.delete(
  "/api/images/:id",
  adminOnly,
  async (req, res) => {
    try {
      const { data: item, error: findError } =
        await supabase
          .from("images")
          .select("*")
          .eq("id", req.params.id)
          .single();

      if (findError) throw findError;

      const { error } = await supabase
        .from("images")
        .delete()
        .eq("id", req.params.id);

      if (error) throw error;

      if (item.storage_path) {
        const { error: storageError } =
          await supabase
            .storage
            .from(BUCKET)
            .remove([item.storage_path]);

        if (storageError) {
          console.error(storageError);
        }
      }

      res.json({
        ok: true
      });
    } catch (e) {
      console.error("Image delete error:", e);

      res.status(500).json({
        error: "이미지를 삭제하지 못했습니다."
      });
    }
  }
);

// 공통 오류 처리
app.use((err, _req, res, _next) => {
  res.status(400).json({
    error: err.message || "요청을 처리하지 못했습니다."
  });
});

module.exports = app;
