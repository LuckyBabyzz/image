# MY IMAGE LIBRARY

개인 이미지 보관함. Vercel + Supabase 기반이며, 링크를 아는 사람은 갤러리를 볼 수 있고 관리자만 등록/삭제할 수 있습니다.

## 1. Supabase 설정
1. https://supabase.com 에서 새 프로젝트를 만듭니다.
2. SQL Editor를 열고 `supabase-setup.sql` 전체를 실행합니다.
3. Project Settings → API에서 Project URL과 `service_role` 키를 확인합니다.
   - `service_role` 키는 절대 공개하거나 브라우저 코드에 넣지 마세요.

## 2. Vercel 환경변수
Vercel 프로젝트 Settings → Environment Variables에 아래 값을 등록합니다.
- `SUPABASE_URL`: Supabase Project URL
- `SUPABASE_SERVICE_ROLE_KEY`: Supabase `service_role` 키
- `ADMIN_PASSWORD`: 관리자 로그인 비밀번호
- `TOKEN_SECRET`: 32자 이상의 무작위 비밀 문자열

## 3. 배포
1. 이 폴더를 GitHub 새 저장소에 업로드합니다.
2. Vercel에서 Add New → Project로 저장소를 가져옵니다.
3. 위 환경변수를 등록하고 Deploy 합니다.
4. 배포된 `https://프로젝트이름.vercel.app` 주소를 공유하면 됩니다.

## 4. 로컬 실행
Node.js 설치 후 프로젝트 폴더에서:
```bash
npm install
```
`.env.example`을 복사해 `.env`로 이름을 바꾸고 실제 값을 입력한 다음:
```bash
npm run dev
```

## 기능
- 이미지 파일 업로드: PNG/JPG/WEBP/GIF/AVIF, 최대 12MB
- 이미지 URL 등록
- 카테고리 및 이름/메모 검색
- 이미지 복사, 저장, 관리자 삭제
- 관리자 인증 토큰은 7일 동안 유지됩니다.

## 알아둘 점
- 링크 접근은 비밀번호 없는 열람 방식입니다. 주소를 받은 사람은 갤러리의 이미지를 볼 수 있습니다.
- 외부 이미지 URL은 해당 이미지 호스트의 CORS 정책에 따라 이미지 자체 복사가 제한될 수 있습니다. 이 경우 주소 복사로 대체되며, 직접 업로드한 이미지는 사이트에서 이미지 복사가 가능합니다.
- Supabase Storage와 DB에 저장되므로 브라우저 캐시를 지워도 등록 이미지가 유지됩니다.
- GIF는 복사 기능이나 브라우저/앱에 따라 정지 이미지로 붙여넣어질 수 있습니다. GIF 원본 보존은 다운로드 기능을 이용하세요.
