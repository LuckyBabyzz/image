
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

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.mimetype)) {
      return cb(
        new Error("PNG, JPG, WEBP, GIF, AVIF 이미지 파일만 업로드할 수 있습니다.")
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
  const payload = String(Date.now() + 1000 * 60 * 60 * 24 * 7);
  return payload + "." + sign(payload);
}

function isAdmin(req) {
  const token = (req.headers.authorization || "")
    .replace(/^Bearer\s+/i, "");

  const parts = token.split(".");

  if (parts.length !== 2 || !TOKEN_SECRET) return false;

  const expected = sign(parts[0]);
  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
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

function safeName(name) {
  return String(name || "image")
    .replace(/[^\w가-힣.-]+/g, "_")
    .slice(0, 90);
}

function validInteger(value, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max;
}

function validOpacity(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 1;
}

// 서버 상태 확인
app.get("/api/health", (_req, res) => {
  const configured = !!(
    SUPABASE_URL &&
    SUPABASE_SERVICE_ROLE_KEY &&
    ADMIN_PASSWORD &&
    TOKEN_SECRET
  );

  res.json({ ok: true, configured });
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

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({
      error: "비밀번호가 올바르지 않습니다."
    });
  }

  res.json({ token: makeToken() });
});

// 이미지 목록
app.get("/api/images", async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("images")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw error;

    res.json({ images: data || [] });
  } catch (e) {
    console.error("이미지 목록 오류:", e);

    res.status(500).json({
      error: "이미지 목록을 불러오지 못했습니다. Supabase 설정을 확인해 주세요."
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

      if (!title) {
        return res.status(400).json({
          error: "이미지 이름을 입력해 주세요."
        });
      }

      let imageUrl = "";
      let sourceType = "url";

      if (req.file) {
        const ext = {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
          "image/gif": "gif",
          "image/avif": "avif"
        }[req.file.mimetype];

        storagePath =
          `${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${ext}`;

        const { error: uploadError } = await supabase
          .storage
          .from(BUCKET)
          .upload(storagePath, req.file.buffer, {
            contentType: req.file.mimetype,
            upsert: false
          });

        if (uploadError) throw uploadError;

        const { data } = supabase
          .storage
          .from(BUCKET)
          .getPublicUrl(storagePath);

        imageUrl = data.publicUrl;
        sourceType = "upload";
      } else {
        imageUrl = String(req.body.url || "").trim();

        let parsed;

        try {
          parsed = new URL(imageUrl);
        } catch {
          return res.status(400).json({
            error: "올바른 이미지 URL을 입력해 주세요."
          });
        }

        if (!["http:", "https:"].includes(parsed.protocol)) {
          return res.status(400).json({
            error: "HTTP 또는 HTTPS 주소만 사용할 수 있습니다."
          });
        }
      }

      const { data, error } = await supabase
        .from("images")
        .insert([{
          title,
          category,
          note,
          image_url: imageUrl,
          storage_path: storagePath,
          source_type: sourceType
        }])
        .select()
        .single();

      if (error) throw error;

      res.json({ image: data });
    } catch (e) {
      if (storagePath) {
        await supabase.storage
          .from(BUCKET)
          .remove([storagePath]);
      }

      console.error("이미지 등록 오류:", e);

      res.status(500).json({
        error: e.message || "이미지 등록에 실패했습니다."
      });
    }
  }
);

// 방송용 URL 생성 또는 설정 변경
app.post("/api/overlays", adminOnly, async (req, res) => {
  try {
    const imageId = Number(req.body.image_id);
    const width = Number(req.body.width);
    const height = Number(req.body.height);
    const opacity = Number(req.body.opacity);
    const positionX = Number(req.body.position_x);
    const positionY = Number(req.body.position_y);
    const keepAspectRatio = req.body.keep_aspect_ratio;

    if (!Number.isSafeInteger(imageId) || imageId <= 0) {
      return res.status(400).json({
        error: "올바른 이미지 번호가 아닙니다."
      });
    }

    if (!validInteger(width, 1, 3840)) {
      return res.status(400).json({
        error: "가로 크기는 1~3840 사이로 설정해 주세요."
      });
    }

    if (!validInteger(height, 1, 2160)) {
      return res.status(400).json({
        error: "세로 크기는 1~2160 사이로 설정해 주세요."
      });
    }

    if (!validOpacity(opacity)) {
      return res.status(400).json({
        error: "투명도는 0~1 사이로 설정해 주세요."
      });
    }

    if (!validInteger(positionX, 0, 100) ||
        !validInteger(positionY, 0, 100)) {
      return res.status(400).json({
        error: "위치 설정이 올바르지 않습니다."
      });
    }

    if (typeof keepAspectRatio !== "boolean") {
      return res.status(400).json({
        error: "비율 유지 설정이 올바르지 않습니다."
      });
    }

    const { data: image, error: imageError } = await supabase
      .from("images")
      .select("id")
      .eq("id", imageId)
      .maybeSingle();

    if (imageError) throw imageError;

    if (!image) {
      return res.status(404).json({
        error: "이미지를 찾을 수 없습니다."
      });
    }

    const { data: existing, error: findError } = await supabase
      .from("image_overlays")
      .select("*")
      .eq("image_id", imageId)
      .maybeSingle();

    if (findError) throw findError;

    const settings = {
      image_id: imageId,
      public_token: existing
        ? existing.public_token
        : crypto.randomBytes(24).toString("hex"),
      width,
      height,
      opacity,
      keep_aspect_ratio: keepAspectRatio,
      position_x: positionX,
      position_y: positionY,
      updated_at: new Date().toISOString()
    };

    let result;

    if (existing) {
      result = await supabase
        .from("image_overlays")
        .update(settings)
        .eq("id", existing.id)
        .select()
        .single();
    } else {
      result = await supabase
        .from("image_overlays")
        .insert([settings])
        .select()
        .single();
    }

    if (result.error) throw result.error;

    res.json({
      overlay: result.data
    });
  } catch (e) {
    console.error("방송용 URL 생성 오류:", e);

    res.status(500).json({
      error: e.message || "방송용 URL을 생성하지 못했습니다."
    });
  }
});

// 방송용 URL 공개 조회
app.get("/api/overlays/:token", async (req, res) => {
  try {
    const publicToken = String(req.params.token || "");

    if (!/^[a-f0-9]{48}$/.test(publicToken)) {
      return res.status(404).json({
        error: "방송용 이미지를 찾을 수 없습니다."
      });
    }

    const { data: overlay, error: overlayError } = await supabase
      .from("image_overlays")
      .select("*")
      .eq("public_token", publicToken)
      .maybeSingle();

    if (overlayError) throw overlayError;

    if (!overlay) {
      return res.status(404).json({
        error: "방송용 이미지를 찾을 수 없습니다."
      });
    }

    const { data: image, error: imageError } = await supabase
      .from("images")
      .select("id, title, image_url")
      .eq("id", overlay.image_id)
      .maybeSingle();

    if (imageError) throw imageError;

    if (!image) {
      return res.status(404).json({
        error: "원본 이미지를 찾을 수 없습니다."
      });
    }

    res.set("Cache-Control", "no-store");

    res.json({
      overlay: {
        width: overlay.width,
        height: overlay.height,
        opacity: Number(overlay.opacity),
        keep_aspect_ratio: overlay.keep_aspect_ratio,
        position_x: overlay.position_x,
        position_y: overlay.position_y
      },
      image: {
        title: image.title,
        image_url: image.image_url
      }
    });
  } catch (e) {
    console.error("방송용 이미지 조회 오류:", e);

    res.status(500).json({
      error: "방송용 이미지를 불러오지 못했습니다."
    });
  }
});

// 이미지 삭제
app.delete("/api/images/:id", adminOnly, async (req, res) => {
  try {
    const { data: item, error: findError } = await supabase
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
      const { error: storageError } = await supabase
        .storage
        .from(BUCKET)
        .remove([item.storage_path]);

      if (storageError) console.error(storageError);
    }

    res.json({ ok: true });
  } catch (e) {
    console.error("이미지 삭제 오류:", e);

    res.status(500).json({
      error: "이미지를 삭제하지 못했습니다."
    });
  }
});

// 오류 처리
app.use((err, _req, res, _next) => {
  res.status(400).json({
    error: err.message || "요청을 처리하지 못했습니다."
  });
});

module.exports = app;
