# Mirror & Pick 웹

USB로 꽂은 안드로이드 폰의 화면을 보고, 사진을 골라 저장하는 웹앱이에요.
크롬OS(크롬북)·윈도우의 **크롬 또는 엣지**에서 열어요: https://mirror-and-pick-web.vercel.app/

## 쓰는 법
1. 폰에서 개발자 옵션의 **USB 디버깅**을 켜요.
2. 케이블로 꽂고 **폰 연결하기** → 내 폰 선택 → 폰에서 **허용**.
3. **화면** 탭: 폰 조작, 글 입력, 전송. 폰에서 복사한 글은 컴퓨터 클립보드에도 들어가요. 화면 녹화(원하면 내 목소리 포함, 폰 소리는 없음), 화면 캡처, 누른 자리 표시, 크게 보기, 파일 보내기(끌어다 놓기)도 돼요.\n   한 번 허용한 폰은 다음부터 꽂으면 바로 연결돼요. **사진** 탭: 골라서 저장.

윈도우에서는 adb·scrcpy·Mirror & Pick 프로그램이 폰을 쓰고 있으면 연결이 안 돼요. 그 프로그램을 끄고 다시 눌러 주세요.
아이폰은 안 돼요. 폰 소리, 무선 연결, 문자·주소록은 아직 없어요.

## 고칠 때
`src/` 를 고친 뒤 `build` 폴더에서 `npm install` 후 `npm run build` → `app.js` 가 새로 만들어져요.
내 컴퓨터에서 열기: `실행하기.bat` (Node 필요, 글꼴 외에는 인터넷 없이 동작)

`vendor/scrcpy-server.bin` 은 [scrcpy](https://github.com/Genymobile/scrcpy) 5.1 의 서버 파일(Apache 2.0)이에요.
폰 연결은 [ya-webadb(Tango)](https://github.com/yume-chan/ya-webadb) 를 써요.
