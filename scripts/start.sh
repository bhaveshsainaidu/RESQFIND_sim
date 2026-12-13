#!/bin/bash
# RESQFIND Simulation Startup Script
# This script starts both the backend and frontend for the RESQFIND simulator

set -e

echo "========================================="
echo "RESQFIND - Disaster Response Simulator"
echo "========================================="
echo ""

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Check if Python is available
if ! command -v python &> /dev/null; then
    echo -e "${YELLOW}Python not found. Please install Python 3.${NC}"
    exit 1
fi

# Check if Node.js is available
if ! command -v node &> /dev/null; then
    echo -e "${YELLOW}Node.js not found. Please install Node.js.${NC}"
    exit 1
fi

# Check if npm is available
if ! command -v npm &> /dev/null; then
    echo -e "${YELLOW}npm not found. Please install npm.${NC}"
    exit 1
fi

echo -e "${GREEN}✓${NC} Prerequisites checked"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# Navigate to backend
cd "$ROOT_DIR/backend" || exit 1

echo ""
echo "Installing backend dependencies..."
if [ ! -d "venv" ]; then
    python -m venv venv
    echo "Created virtual environment"
fi

source venv/bin/activate

# Install Python dependencies
pip install -q -r "$ROOT_DIR/requirements.txt" 2>/dev/null

# Start backend in background
echo "Starting backend server..."
cd "$ROOT_DIR/backend/app"
python -B main.py > /tmp/resqfind-backend.log 2>&1 &
BACKEND_PID=$!

echo "Backend started (PID: $BACKEND_PID)"
echo "Backend logs: tail -f /tmp/resqfind-backend.log"

# Wait for backend to start
sleep 2

# Check if backend is running
if kill -0 $BACKEND_PID 2>/dev/null; then
    echo -e "${GREEN}✓${NC} Backend server is running"
else
    echo -e "${YELLOW}⚠${NC} Backend may have failed to start. Check logs."
    cat /tmp/resqfind-backend.log
fi

# Navigate to frontend
cd "$ROOT_DIR" || exit 1

echo ""
echo "Installing frontend dependencies..."
cd frontend

if [ ! -d "node_modules" ]; then
    npm install --legacy-peer-deps 2>&1 | tail -5
    echo "Frontend dependencies installed"
else
    echo "Frontend dependencies already installed"
fi

# Start frontend
echo "Starting frontend development server..."
npm run dev > /tmp/resqfind-frontend.log 2>&1 &
FRONTEND_PID=$!

echo "Frontend started (PID: $FRONTEND_PID)"
echo "Frontend available at: http://localhost:5173"
echo ""

echo "========================================="
echo "RESQFIND Simulation Running"
echo "========================================="
echo ""
echo "Backend API:  http://127.0.0.1:8000"
echo "Frontend UI:  http://localhost:5173"
echo ""
echo "Modes available:"
echo "  1. Device Lab - 3D hardware design"
echo "  2. Network Simulator - Wireless mesh"
echo "  3. Rescue Command - Geographic dashboard"
echo ""
echo "Press Ctrl+C to stop both servers"
echo ""

# Wait for interrupt
trap "echo ''; echo 'Shutting down...'; kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; exit 0" INT

# Keep script running
while true; do
    # Check if processes are still running
    if ! kill -0 $BACKEND_PID 2>/dev/null; then
        echo -e "${YELLOW}Backend process ended.${NC}"
        break
    fi
    if ! kill -0 $FRONTEND_PID 2>/dev/null; then
        echo -e "${YELLOW}Frontend process ended.${NC}"
        break
    fi
    sleep 5
done