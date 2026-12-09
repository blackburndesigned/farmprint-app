-- A v0.9.41 (main e92762f) database: demo seed, two units Printed, one Printing,
-- one color at 0 g. Made with that build's fp-core; used by the inventory upgrade test.
BEGIN TRANSACTION;
CREATE TABLE catalog_parts (
            id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            name TEXT NOT NULL,
            is_tracked INTEGER NOT NULL DEFAULT 1,
            is_color_only INTEGER NOT NULL DEFAULT 0,
            default_filament_id TEXT NOT NULL,
            grams REAL NOT NULL,
            print_minutes INTEGER NOT NULL,
            unit_cost REAL NOT NULL,
            mesh_file TEXT NOT NULL,
            sort_order INTEGER NOT NULL
        );
INSERT INTO "catalog_parts" VALUES('part-demo-base','prod-demo-widget','Base',1,0,'fil-demo-red',10.0,20,0.2,'base.stl',0);
INSERT INTO "catalog_parts" VALUES('part-demo-lid','prod-demo-widget','Lid',1,0,'fil-demo-blue',5.0,10,0.1,'lid.stl',1);
INSERT INTO "catalog_parts" VALUES('part-demo-deco','prod-demo-widget','Decoration',0,1,'fil-demo-white',0.0,0,0.0,'deco.stl',2);
INSERT INTO "catalog_parts" VALUES('part-demo-body','prod-demo-gadget','Body',1,0,'fil-demo-gray',8.0,16,0.15,'body.stl',0);
CREATE TABLE filaments (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            brand TEXT NOT NULL,
            material TEXT NOT NULL,
            hex TEXT NOT NULL,
            cost_per_kg REAL NOT NULL,
            grams_remaining REAL NOT NULL
        , vendor TEXT);
INSERT INTO "filaments" VALUES('fil-demo-red','Red','Demo Brand','PLA','#D9473F',20.0,900.0,NULL);
INSERT INTO "filaments" VALUES('fil-demo-blue','Blue','Demo Brand','PLA','#3F6FD9',20.0,850.0,NULL);
INSERT INTO "filaments" VALUES('fil-demo-white','White','Demo Brand','PLA','#F2F2F2',20.0,0.0,NULL);
INSERT INTO "filaments" VALUES('fil-demo-gray','Gray','Demo Brand','PLA','#808080',20.0,750.0,NULL);
CREATE TABLE flow_events (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            id TEXT NOT NULL UNIQUE,
            created_at TEXT NOT NULL,
            kind TEXT NOT NULL,
            order_id TEXT,
            order_code TEXT,
            customer_name TEXT,
            line_id TEXT,
            item_label TEXT,
            product_id TEXT,
            product_name TEXT,
            part_id TEXT,
            part_name TEXT,
            unit_id TEXT,
            filament_name TEXT NOT NULL,
            filament_hex TEXT NOT NULL,
            from_state TEXT,
            to_state TEXT NOT NULL,
            printer_id TEXT,
            printer_name TEXT,
            actor_device TEXT NOT NULL,
            source_surface TEXT NOT NULL,
            action_label TEXT NOT NULL,
            failure_reason TEXT,
            failure_note TEXT,
            cost_impact_cents INTEGER NOT NULL DEFAULT 0,
            can_undo INTEGER NOT NULL DEFAULT 1
        , batch_id TEXT, undone_at TEXT, prev_printer_id TEXT, prev_filament_id TEXT, prev_reprint_count INTEGER, prev_plate_job_id TEXT);
INSERT INTO "flow_events" VALUES(1,'ev-demo-1','2026-01-01T00:01:00Z','StagedToPrinter','ord-demo-1','FP-DEMO-0001','Sam Example','line-demo-1','Widget #1','prod-demo-widget','Widget','part-demo-lid','Lid','unit-demo-1-lid','Blue','#3F6FD9','Queued','Queued',NULL,NULL,'Demo Device','Demo','Demo event',NULL,NULL,0,0,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "flow_events" VALUES(2,'ev-demo-2','2026-01-01T00:02:00Z','StagedToPrinter','ord-demo-2','FP-DEMO-0002','Alex Sample','line-demo-2','Widget #2','prod-demo-widget','Widget','part-demo-lid','Lid','unit-demo-2-lid','Blue','#3F6FD9','Queued','Queued',NULL,NULL,'Demo Device','Demo','Demo event',NULL,NULL,0,0,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "flow_events" VALUES(3,'ev-demo-3','2026-01-01T00:03:00Z','StagedToPrinter','ord-demo-3','FP-DEMO-0003','Jamie Test','line-demo-3','Widget #3','prod-demo-widget','Widget','part-demo-lid','Lid','unit-demo-3-lid','Blue','#3F6FD9','Queued','Queued',NULL,NULL,'Demo Device','Demo','Demo event',NULL,NULL,0,0,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "flow_events" VALUES(4,'ev-demo-4','2026-01-01T00:04:00Z','StagedToPrinter','ord-demo-4','FP-DEMO-0004','Riley Demo','line-demo-4','Widget #4','prod-demo-widget','Widget','part-demo-lid','Lid','unit-demo-4-lid','Blue','#3F6FD9','Queued','Queued',NULL,NULL,'Demo Device','Demo','Demo event',NULL,NULL,0,0,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "flow_events" VALUES(5,'ev-demo-5','2026-01-01T00:05:00Z','StagedToPrinter','ord-demo-1','FP-DEMO-0001','Sam Example','line-demo-1','Widget #1','prod-demo-widget','Widget','part-demo-lid','Lid','unit-demo-1-lid','Blue','#3F6FD9','Queued','Queued',NULL,NULL,'Demo Device','Demo','Demo event',NULL,NULL,0,0,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "flow_events" VALUES(6,'c5dfa8fd-b89b-4623-b8ad-a4b5ae40106d','2026-12-09T01:35:34Z','StartedPrint','ord-demo-1','FP-DEMO-0001','Sam Example','line-demo-1','Widget #1','prod-demo-widget','Widget','part-demo-base','Base','unit-demo-1-base','Red','#D9473F','Queued','Printing','prn-demo-2','Printer 2','Old build','Test','Old move',NULL,NULL,0,1,'9e182923-af9c-44ee-ba89-44b43d2a64c2',NULL,NULL,'fil-demo-red',0,NULL);
INSERT INTO "flow_events" VALUES(7,'054002c6-92e6-4d94-890c-a61ea44db4d0','2026-12-09T01:35:34Z','StartedPrint','ord-demo-1','FP-DEMO-0001','Sam Example','line-demo-1','Widget #1','prod-demo-widget','Widget','part-demo-lid','Lid','unit-demo-1-lid','Blue','#3F6FD9','Queued','Printing','prn-demo-2','Printer 2','Old build','Test','Old move',NULL,NULL,0,1,'9e182923-af9c-44ee-ba89-44b43d2a64c2',NULL,NULL,'fil-demo-blue',0,NULL);
INSERT INTO "flow_events" VALUES(8,'d43858d6-f244-4f93-bcd7-32e4cce577d7','2026-12-09T01:35:34Z','PrintedDone','ord-demo-1','FP-DEMO-0001','Sam Example','line-demo-1','Widget #1','prod-demo-widget','Widget','part-demo-base','Base','unit-demo-1-base','Red','#D9473F','Printing','Printed','prn-demo-2','Printer 2','Old build','Test','Old move',NULL,NULL,0,1,'9002438f-1fff-421a-a843-13447e2c99bd',NULL,'prn-demo-2','fil-demo-red',0,'FA167D14-365D-4D95-9BE3-0BC9016938B0');
INSERT INTO "flow_events" VALUES(9,'faca2f4f-1d0c-43e0-96bf-89d7e882f670','2026-12-09T01:35:34Z','PrintedDone','ord-demo-1','FP-DEMO-0001','Sam Example','line-demo-1','Widget #1','prod-demo-widget','Widget','part-demo-lid','Lid','unit-demo-1-lid','Blue','#3F6FD9','Printing','Printed','prn-demo-2','Printer 2','Old build','Test','Old move',NULL,NULL,0,1,'9002438f-1fff-421a-a843-13447e2c99bd',NULL,'prn-demo-2','fil-demo-blue',0,'FA167D14-365D-4D95-9BE3-0BC9016938B0');
INSERT INTO "flow_events" VALUES(10,'2aa77e80-3a59-4e13-a120-f4b987df91b8','2026-12-09T01:35:34Z','StartedPrint','ord-demo-2','FP-DEMO-0002','Alex Sample','line-demo-2','Widget #2','prod-demo-widget','Widget','part-demo-base','Base','unit-demo-2-base','Red','#D9473F','Queued','Printing','prn-demo-2','Printer 2','Old build','Test','Old move',NULL,NULL,0,1,'4dcbfd98-f7c5-4f02-94a8-d10187f67793',NULL,NULL,'fil-demo-red',0,NULL);
CREATE TABLE imported_store_orders (
            remote_id TEXT PRIMARY KEY,
            order_id TEXT NOT NULL,
            imported_at TEXT NOT NULL
        );
CREATE TABLE order_lines (
            id TEXT PRIMARY KEY,
            order_id TEXT NOT NULL,
            product_id TEXT NOT NULL,
            item_label TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            unit_price_cents INTEGER NOT NULL,
            custom_text TEXT
        , view_camera_json TEXT, included_part_ids_json TEXT);
INSERT INTO "order_lines" VALUES('line-demo-1','ord-demo-1','prod-demo-widget','Widget #1',1,1000,NULL,NULL,NULL);
INSERT INTO "order_lines" VALUES('line-demo-2','ord-demo-2','prod-demo-widget','Widget #2',1,1000,NULL,NULL,NULL);
INSERT INTO "order_lines" VALUES('line-demo-3','ord-demo-3','prod-demo-widget','Widget #3',1,1000,NULL,NULL,NULL);
INSERT INTO "order_lines" VALUES('line-demo-4','ord-demo-4','prod-demo-widget','Widget #4',1,1000,NULL,NULL,NULL);
CREATE TABLE orders (
            id TEXT PRIMARY KEY,
            order_code TEXT NOT NULL,
            customer_name TEXT NOT NULL,
            customer_email TEXT NOT NULL,
            source TEXT NOT NULL,
            is_rush INTEGER NOT NULL DEFAULT 0,
            is_on_hold INTEGER NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '',
            shipping_charged_cents INTEGER NOT NULL DEFAULT 0,
            shipping_cost_cents INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        , ship_status TEXT, packed_at TEXT, shipped_at TEXT, tracking_number TEXT, box_preset_id TEXT, remote_id TEXT, ship_by TEXT);
INSERT INTO "orders" VALUES('ord-demo-1','FP-DEMO-0001','Sam Example','customer1@example.com','manual',0,0,'',0,0,'2026-01-01T00:00:00Z','2026-12-09T01:35:34Z',NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "orders" VALUES('ord-demo-2','FP-DEMO-0002','Alex Sample','customer2@example.com','manual',0,0,'',0,0,'2026-01-01T00:00:00Z','2026-12-09T01:35:34Z',NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "orders" VALUES('ord-demo-3','FP-DEMO-0003','Jamie Test','customer3@example.com','manual',0,0,'',0,0,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z',NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "orders" VALUES('ord-demo-4','FP-DEMO-0004','Riley Demo','customer4@example.com','manual',0,0,'',0,0,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z',NULL,NULL,NULL,NULL,NULL,NULL,NULL);
CREATE TABLE overstock (
            id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            part_id TEXT NOT NULL,
            filament_id TEXT NOT NULL,
            quantity INTEGER NOT NULL
        );
CREATE TABLE part_units (
            id TEXT PRIMARY KEY,
            order_id TEXT NOT NULL,
            line_id TEXT NOT NULL,
            product_id TEXT NOT NULL,
            part_id TEXT NOT NULL,
            unit_index INTEGER NOT NULL,
            filament_id TEXT NOT NULL,
            state TEXT NOT NULL,
            printer_id TEXT,
            plate_job_id TEXT,
            reprint_count INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        );
INSERT INTO "part_units" VALUES('unit-demo-1-base','ord-demo-1','line-demo-1','prod-demo-widget','part-demo-base',1,'fil-demo-red','Printed','prn-demo-2','FA167D14-365D-4D95-9BE3-0BC9016938B0',0,'2026-12-09T01:35:34Z');
INSERT INTO "part_units" VALUES('unit-demo-1-lid','ord-demo-1','line-demo-1','prod-demo-widget','part-demo-lid',1,'fil-demo-blue','Printed','prn-demo-2','FA167D14-365D-4D95-9BE3-0BC9016938B0',0,'2026-12-09T01:35:34Z');
INSERT INTO "part_units" VALUES('unit-demo-2-base','ord-demo-2','line-demo-2','prod-demo-widget','part-demo-base',1,'fil-demo-red','Printing','prn-demo-2','DC280CBA-3BFC-491F-9A3A-9CB7C61300C2',0,'2026-12-09T01:35:34Z');
INSERT INTO "part_units" VALUES('unit-demo-2-lid','ord-demo-2','line-demo-2','prod-demo-widget','part-demo-lid',1,'fil-demo-blue','Queued',NULL,NULL,0,'2026-01-01T00:00:00Z');
INSERT INTO "part_units" VALUES('unit-demo-3-base','ord-demo-3','line-demo-3','prod-demo-widget','part-demo-base',1,'fil-demo-red','Queued',NULL,NULL,0,'2026-01-01T00:00:00Z');
INSERT INTO "part_units" VALUES('unit-demo-3-lid','ord-demo-3','line-demo-3','prod-demo-widget','part-demo-lid',1,'fil-demo-blue','Queued',NULL,NULL,0,'2026-01-01T00:00:00Z');
INSERT INTO "part_units" VALUES('unit-demo-4-base','ord-demo-4','line-demo-4','prod-demo-widget','part-demo-base',1,'fil-demo-red','Queued',NULL,NULL,0,'2026-01-01T00:00:00Z');
INSERT INTO "part_units" VALUES('unit-demo-4-lid','ord-demo-4','line-demo-4','prod-demo-widget','part-demo-lid',1,'fil-demo-blue','Queued',NULL,NULL,0,'2026-01-01T00:00:00Z');
CREATE TABLE printer_feeder_spools (
            feeder_id TEXT NOT NULL,
            position INTEGER NOT NULL,
            filament_id TEXT NOT NULL,
            PRIMARY KEY (feeder_id, position)
        );
CREATE TABLE printer_feeders (
            id TEXT PRIMARY KEY,
            printer_id TEXT NOT NULL,
            position INTEGER NOT NULL,
            name TEXT NOT NULL,
            slot_count INTEGER NOT NULL,
            is_dry_box INTEGER NOT NULL DEFAULT 0,
            note TEXT
        , nozzle TEXT);
CREATE TABLE printer_print_areas (
            id TEXT PRIMARY KEY,
            printer_id TEXT NOT NULL,
            position INTEGER NOT NULL,
            name TEXT NOT NULL,
            nozzle TEXT NOT NULL DEFAULT 'both',
            width_mm REAL NOT NULL,
            depth_mm REAL NOT NULL,
            height_mm REAL NOT NULL,
            x_mm REAL NOT NULL DEFAULT 0,
            y_mm REAL NOT NULL DEFAULT 0
        );
CREATE TABLE printer_slots (
            printer_id TEXT NOT NULL,
            slot_index INTEGER NOT NULL,
            filament_id TEXT NOT NULL,
            PRIMARY KEY (printer_id, slot_index)
        );
INSERT INTO "printer_slots" VALUES('prn-demo-1',1,'fil-demo-red');
INSERT INTO "printer_slots" VALUES('prn-demo-1',2,'fil-demo-blue');
INSERT INTO "printer_slots" VALUES('prn-demo-2',1,'fil-demo-white');
CREATE TABLE printer_status_log (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            printer_id TEXT NOT NULL,
            status TEXT NOT NULL,
            changed_at TEXT NOT NULL
        );
INSERT INTO "printer_status_log" VALUES(1,'prn-demo-1','Idle','2026-12-09T01:35:34Z');
INSERT INTO "printer_status_log" VALUES(2,'prn-demo-2','Printing','2026-12-09T01:35:34Z');
INSERT INTO "printer_status_log" VALUES(3,'prn-demo-3','Idle','2026-12-09T01:35:34Z');
INSERT INTO "printer_status_log" VALUES(4,'prn-demo-4','Idle','2026-12-09T01:35:34Z');
INSERT INTO "printer_status_log" VALUES(5,'prn-demo-2','Idle','2026-12-09T01:35:34Z');
INSERT INTO "printer_status_log" VALUES(6,'prn-demo-2','Printing','2026-12-09T01:35:34Z');
CREATE TABLE printers (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            model TEXT NOT NULL,
            nozzle_mm REAL NOT NULL,
            status TEXT NOT NULL,
            utilization_pct REAL NOT NULL DEFAULT 0.0
        , bed_x_mm REAL, bed_y_mm REAL, bed_z_mm REAL, extruder_clearance_radius REAL, extruder_clearance_dist_to_rod REAL, extruder_clearance_height_to_rod REAL, extruder_clearance_height_to_lid REAL);
INSERT INTO "printers" VALUES('prn-demo-1','Printer 1','Demo Printer',0.4,'Printing',50.0,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "printers" VALUES('prn-demo-2','Printer 2','Demo Printer',0.4,'Idle',0.0,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "printers" VALUES('prn-demo-3','Printer 3','Demo Printer',0.4,'Idle',0.0,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "printers" VALUES('prn-demo-4','Printer 4','Demo Printer',0.4,'Idle',0.0,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
CREATE TABLE products (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            sku TEXT NOT NULL,
            price_cents INTEGER NOT NULL,
            packed_weight_oz REAL NOT NULL,
            default_box_name TEXT NOT NULL,
            box_cost_cents INTEGER NOT NULL,
            supports_custom_text INTEGER NOT NULL DEFAULT 0
        , price_mode TEXT);
INSERT INTO "products" VALUES('prod-demo-widget','Widget','DEMO-W',1000,2.0,'Small',100,0,NULL);
INSERT INTO "products" VALUES('prod-demo-gadget','Gadget','DEMO-G',500,1.0,'Small',100,0,NULL);
CREATE TABLE shop_settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL
        );
INSERT INTO "shop_settings" VALUES('insights_tracking','{"since":"2026-12-09T01:35:34Z"}');
INSERT INTO "shop_settings" VALUES('printer_clearance_copied','true');
CREATE INDEX idx_printer_status_log_printer ON printer_status_log(printer_id, seq);
CREATE INDEX idx_order_lines_order ON order_lines(order_id);
CREATE INDEX idx_part_units_order_line ON part_units(order_id, line_id);
CREATE INDEX idx_part_units_line ON part_units(line_id);
CREATE INDEX idx_catalog_parts_product ON catalog_parts(product_id);
CREATE INDEX idx_flow_events_order_unit ON flow_events(order_id, unit_id);
CREATE INDEX idx_flow_events_unit ON flow_events(unit_id);
CREATE INDEX idx_flow_events_batch ON flow_events(batch_id);
CREATE INDEX idx_overstock_product_part_filament ON overstock(product_id, part_id, filament_id);
CREATE INDEX idx_printer_feeders_printer ON printer_feeders(printer_id, position);
CREATE INDEX idx_printer_print_areas_printer ON printer_print_areas(printer_id, position);
COMMIT;
