#!/bin/bash
cd "$(dirname "$0")"
java -cp target/tita-h5-1.0.0.jar so.tita.SeedData
