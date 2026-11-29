# Query plans (phase 3)

`EXPLAIN QUERY PLAN` on the seeded 132,000-event database. The lines that matter:

- `SEARCH e USING INDEX events_boundary (ts>? AND ts<?)`: only events in the time range are read, and no `title_change` rows.
- `SEARCH ... USING COVERING INDEX events_type_ts (type=? AND ts<?)`: the last focus and the pause state before the range are found without reading history.

The `USE TEMP B-TREE` lines are in-memory sorts of those few rows for the window functions.

## GET /v1/sessions

```
CO-ROUTINE seq
  CO-ROUTINE (subquery-23)
    CO-ROUTINE (subquery-24)
      CO-ROUTINE st
        CO-ROUTINE (subquery-25)
          MATERIALIZE ev
            CO-ROUTINE (subquery-26)
              MERGE (UNION ALL)
                LEFT
                  SEARCH e USING INDEX events_boundary (ts>? AND ts<?)
                  SCALAR SUBQUERY 10
                    MATERIALIZE lo
                      SCAN CONSTANT ROW
                      SCALAR SUBQUERY 1
                        SEARCH events USING COVERING INDEX events_type_ts (type=? AND ts<?)
                    SCAN lo
                RIGHT
                  CO-ROUTINE pause_type
                    SCAN 7 CONSTANT ROWS
                  SCAN pause_type
                  SEARCH e USING INTEGER PRIMARY KEY (rowid=?)
                  CORRELATED SCALAR SUBQUERY 13
                    SEARCH x USING COVERING INDEX events_type_ts (type=? AND ts<?)
                    SCALAR SUBQUERY 12
                      SCAN lo
                  USE TEMP B-TREE FOR ORDER BY
            SCAN (subquery-26)
          SCAN ev
          USE TEMP B-TREE FOR ORDER BY
        SCAN (subquery-25)
      SCAN st
      USE TEMP B-TREE FOR ORDER BY
    SCAN (subquery-24)
  SCAN (subquery-23)
SCAN seq
SEARCH e USING INTEGER PRIMARY KEY (rowid=?)
SCALAR SUBQUERY 20
  MATERIALIZE after_to
    SEARCH e USING INDEX events_boundary (ts>?)
  SCAN after_to
USE TEMP B-TREE FOR ORDER BY
```

## POST /v1/rollups

```
MATERIALIZE intervals
  CO-ROUTINE (subquery-25)
    SCAN json_each VIRTUAL TABLE INDEX 1:
    USE TEMP B-TREE FOR ORDER BY
  SCAN (subquery-25)
MATERIALIZE s
  CO-ROUTINE seq
    CO-ROUTINE (subquery-26)
      CO-ROUTINE (subquery-27)
        CO-ROUTINE st
          CO-ROUTINE (subquery-28)
            MATERIALIZE ev
              CO-ROUTINE (subquery-29)
                MERGE (UNION ALL)
                  LEFT
                    SEARCH e USING INDEX events_boundary (ts>? AND ts<?)
                    SCALAR SUBQUERY 10
                      MATERIALIZE lo
                        SCAN CONSTANT ROW
                        SCALAR SUBQUERY 1
                          SEARCH events USING COVERING INDEX events_type_ts (type=? AND ts<?)
                      SCAN lo
                  RIGHT
                    CO-ROUTINE pause_type
                      SCAN 7 CONSTANT ROWS
                    SCAN pause_type
                    SEARCH e USING INTEGER PRIMARY KEY (rowid=?)
                    CORRELATED SCALAR SUBQUERY 13
                      SEARCH x USING COVERING INDEX events_type_ts (type=? AND ts<?)
                      SCALAR SUBQUERY 12
                        SCAN lo
                    USE TEMP B-TREE FOR ORDER BY
              SCAN (subquery-29)
            SCAN ev
            USE TEMP B-TREE FOR ORDER BY
          SCAN (subquery-28)
        SCAN st
        USE TEMP B-TREE FOR ORDER BY
      SCAN (subquery-27)
    SCAN (subquery-26)
  SCAN seq
  SEARCH e USING INTEGER PRIMARY KEY (rowid=?)
SCAN intervals
SCAN s
USE TEMP B-TREE FOR GROUP BY
USE TEMP B-TREE FOR ORDER BY
```
