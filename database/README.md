# 로컬 MySQL 설정

새 데모 DB는 MySQL Workbench에서 `01_schema.sql`과 `02_sample_data.sql`을 차례로 실행합니다. 첫 파일은 같은 이름의 DB를 삭제한 뒤 다시 생성하므로 기존 데이터를 유지할 때는 실행하지 않습니다. MySQL CLI에서는 database 폴더에서 `SOURCE 00_init_all.sql;`을 사용할 수 있습니다.

현재 테이블은 Users, Customers, AccessLogs, Audits, AdminSettings, BlockedRequests입니다. 계정과 고객, 접근·감사 이력을 유지하면서 이전 구조를 업그레이드하려면 적용하지 않은 07~14 마이그레이션을 번호 순으로 실행합니다. 11은 쓰지 않는 개인정보 사본·유형·파기 요청 테이블을 제거하고, 접근 로그에 변경 항목명을 추가합니다. 14는 접근 IP, 감사 통계, 계정·고객 등록 관련 날짜 컬럼을 제거합니다.

03~06 SQL은 이전 모델의 참고 자료입니다. 현재 스키마를 초기화할 때는 실행하지 않습니다. 접속 정보와 백엔드 실행 방법은 [프로젝트 README](../README.md#로컬-실행)를 참조하세요.
