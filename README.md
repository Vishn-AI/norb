# Norbert Uno

Norbert is Vishn's operational intelligence product. It accepts bounded business responsibilities, maintains their state, advances permitted work, and verifies outcomes from evidence.

## Development status

This repository was empty at project start. The first implementation establishes an executable local MVP foundation. It is not yet a production autonomous service.

## Requirements

- Node.js 20 or newer
- No third-party runtime dependencies for the initial local MVP

## Run

```bash
npm test
npm start
```

The local service listens on `127.0.0.1:4177` by default. Data is persisted under `.norbert-data/` unless `NORBERT_DATA_DIR` is set.

## Safety boundary

The initial implementation can create and maintain proposal responsibilities and generate editable proposal assets. It does not send external communications, sign contracts, set prices, or make commitments on behalf of a business. Delivery remains an explicit, unimplemented connector until a real provider is configured and tested.

Do not use confidential customer data in this local MVP. It has no production authentication, tenant isolation, encryption-at-rest guarantee, backup system, or security review.
