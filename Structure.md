paylink-backend/
├── .github/
│   ├── workflows/
│   │   └── ci.yml                 # build + lint + test
│   └── pull_request_template.md
├── docs/
│   ├── requirements.md            # Member 1 + 2
│   ├── prompt-log.md              # الفريق كله (Member 4 بيجمع)
│   ├── design/                    # Member 3 (source files)
│   │   ├── use-case.mmd
│   │   ├── class-diagram.mmd
│   │   ├── state-diagram.mmd
│   │   ├── sequence-pay-bill.mmd
│   │   ├── sequence-refund.mmd
│   │   └── er-diagram.mmd
│   └── adr/                       # للـ Phase 2 (فاضي دلوقتي)
│       └── .gitkeep
├── src/                           # الكود (حسب الـ stack)
│   ├── accounts-wallet/
│   ├── biller-catalog/
│   ├── payment-processing/
│   ├── biller-integration/
│   ├── fees-commissions/
│   ├── notifications/
│   ├── fraud-checks/
│   └── reconciliation/
├── mock-billers/                  # Phase 2
│   ├── electroco/
│   ├── aquaco/
│   └── topupnet/
├── migrations/                    # database schema migrations
├── tests/                         # أو جوه كل module حسب الـ framework
├── Dockerfile
├── docker-compose.yml
├── .gitignore
├── .env.example                   # قيم تجريبية بس، من غير أسرار
└── README.md