# SeatFlow 기술 포트폴리오

[공개 체험](https://seatflow.seungjuh.com) · [로컬 실행](../README.md) · [기획과 완료 기준](01-phase-plan.md) · [단일 서버 운영](../deploy/README.md)

| 주제 | 설계·검증 | 시연 |
|---|---|---|
| 예매 흐름과 예외 | [상태 전이](02-phase1.md) | [시나리오](phase1-demo.mp4) |
| 인증·권한과 회차별 재고 | [ERD와 인덱스](03-phase2.md) | [공연 목록](https://seatflow.seungjuh.com) |
| 좌석 경쟁 | [다중 좌석 원자성](04-phase3.md) | [충돌과 복구](phase3-holds.mp4) |
| 관객의 주문 | [결제 멱등성과 예매 내역](05-phase4.md) | [예매 전체 흐름](phase4-mvp.mp4) |
| 기획자 도구 | [좌석 편집·1만 석 렌더링](06-phase5.md) | [좌석 편집](phase5-editor.mp4) |
| 실시간 동기화 | [HTTP 폴링 비교와 장애 재현](07-phase6.md) | [3개 화면 자동 검증](../tests/live.browser.mjs) |
| 취소·환불·입장 | [QR 경합과 원장 대조](08-phase7.md) | [관객·담당자](phase7-entry.mp4) |
| 대기열과 성능 | [최종 구조·ERD·부하 원본·복구 기록](09-phase8.md) | [대기부터 예매까지](phase8-queue.mp4) |
| Phase 8.5 보안 | [체험 격리·인증·요청 제한·배포](10-phase8-5.md) | [응답 헤더 검증](../tests/seo.mjs) |
