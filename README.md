# Prime Haven Properties

A full-stack real estate listings and property management platform designed for a fictional Nigerian real estate agency.

Prime Haven provides a public property discovery website, a dedicated agent portal, and an administration portal for property moderation, agent management and customer inquiries.

**Live Demo:** [prime-haven-ruddy.vercel.app](https://prime-haven-ruddy.vercel.app/)

> Concept project: listings are fictional. This application is a portfolio demonstration, not an operating real estate agency.

## Features

### Public Website

- Property discovery with advanced search and filtering.
- Property listings for sale and rent.
- Detailed property pages with image galleries.
- Property favourites without account registration.
- Customer inquiries and viewing requests.
- Responsive, mobile-first interface.
- Server-side rendering and SEO metadata.

### Agent Portal

- Secure staff authentication.
- Property creation and management.
- Private drafts and property submission workflows.
- Image uploads and gallery management.
- Property duplication, archival and restoration.
- Customer inquiry management.
- Agent profile management.

### Administration Portal

- Agent account creation and management.
- Property review, approval and rejection.
- Featured and verified property management.
- Property reassignment and controlled agent recovery.
- Customer inquiry oversight.
- Website configuration.
- Administrative audit logs.

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL |
| ORM | Prisma |
| Validation | Zod |
| Database hosting | Neon |
| Image management | Cloudinary |
| Transactional email | Resend |
| Deployment | Vercel |
| Version control | Git and GitHub |

## System Architecture

The application uses a separated frontend and backend architecture with a Backend-for-Frontend (BFF) layer.

```mermaid
flowchart TD
    A[Browser] --> B[Next.js Frontend]
    B --> C[Backend-for-Frontend]
    C --> D[Express REST API]
    D --> E[Prisma ORM]
    E --> F[(Neon PostgreSQL)]
    D --> G[Cloudinary]
    D --> H[Resend]
    A -->|Authorized signed uploads| G
```

The Express backend serves as the authoritative layer for authentication, authorization, business logic and database operations.

## Engineering Highlights

- Role-based access control and resource ownership enforcement.
- PostgreSQL-backed sessions with server-side revocation.
- Secure HTTP-only cookies and CSRF protection.
- Controlled property lifecycle and moderation workflows.
- Private agent drafts with restricted administrative access.
- Optimistic concurrency control using resource versions.
- Signed direct-to-Cloudinary image uploads.
- Persistent rate limiting and inquiry delivery tracking.
- Transactional database operations.
- Scheduled data retention and abandoned asset cleanup.
- Structured audit logging.
- Automated backend integration and frontend tests.

## Project Structure

```text
prime-haven/
├── frontend/    # Next.js application and BFF
├── backend/     # Express API, Prisma and business logic
├── docs/        # Requirements and technical documentation
└── README.md
```

## Getting Started

### Prerequisites

- Node.js 22 or later
- npm
- PostgreSQL and PostgreSQL command-line tools
- Git

Clone the repository:

```bash
git clone https://github.com/akindeleDaniel/prime-haven.git
cd prime-haven
```

Install dependencies separately in the frontend and backend directories using `npm ci`.

Configure the environment using the supplied `backend/.env.example` and `frontend/.env.example` files.

Use a local development database and keep all credentials outside version control.

From the backend directory:

```bash
npm run db:generate
npm run db:migrate:local
npm run admin:init
npm run settings:init
npm run dev
```

From the frontend directory, in a separate terminal:

```bash
npm run dev
```

The frontend runs at `http://localhost:3000` and the backend at `http://localhost:3001` by default.

There are no default administrator credentials.

## Testing

The project includes automated tests covering authentication, authorization, property workflows, inquiry privacy and database operations.

Backend:

```bash
npm run type-check
npm run build
npm test
```

Frontend:

```bash
npm run lint
npx tsc --noEmit
npm run build
```

Integration tests require isolated local PostgreSQL resources. External provider operations are mocked where appropriate.

## Documentation

The project includes structured engineering documentation covering:

- Functional requirements.
- Technical architecture and design decisions.
- Development roadmap and requirements traceability.
- Database design.
- API contracts.
- Risk management.

See the [docs directory](docs/) for further information.

## Project Status

The application is deployed as a fictional portfolio demonstration. Final production acceptance and operational verification remain in progress.

## Author

**Daniel Akindele**

Full-stack developer focused on building secure, maintainable and scalable web applications.

## Screenshots

### Public Homepage
![Prime Haven Homepage](docs/screenshots/homepage.webp)

### Property Discovery
![Property Listings](docs/screenshots/property-listings.webp)

### Property Details
![Property Details](docs/screenshots/property-details.webp)

### Agent Workspace
![Agent Dashboard](docs/screenshots/agent-dashboard.webp)

### Property Management
![Property Editor](docs/screenshots/property-editor.webp)

### Administrator Portal
![Admin Dashboard](docs/screenshots/admin-dashboard.webp)

### Contact Us
![Contact Us](docs/screenshots/contact-us.webp)

[GitHub](https://github.com/akindeleDaniel)