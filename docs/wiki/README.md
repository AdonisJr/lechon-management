# Wiki

| Page | Read it for |
|---|---|
| [Development](development.md) | Setup for both systems, local database, migrations, deployment |
| [Architecture](architecture.md) | How pages, API and database fit together; authentication |
| [Data model](data-model.md) | Fields, enums and relationships |
| [Orders and slots](orders-and-slots.md) | The order lifecycle and cooking workflow |
| [API reference](api.md) | Endpoints, parameters, errors |
| [Known issues](known-issues.md) | Confirmed bugs and security gaps |
| [Build plan](../plan/tickets.md) | Tickets for the new booking system, and open decisions |

## Terms

| Term | Meaning |
|---|---|
| Order | One customer's request for a lechon |
| `typeOrder` | `order` or `labor`. Presumably `labor` means the customer supplies the animal and pays for roasting; confirm with the business |
| Slot | A place to cook, such as an oven or pit, with a capacity |
| Assign | Put an order in a slot; cooking starts immediately |
| Unassign | Take an order out of its slot; cooking is finished |
