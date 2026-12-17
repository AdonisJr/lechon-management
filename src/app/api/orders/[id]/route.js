import { NextResponse } from 'next/server';
import connectToDatabase from '@/app/lib/mongodb';
import Order from '@/app/models/Order';
import User from '@/app/models/User';
import LechonSlot from '@/app/models/LechonSlot';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

// GET /api/orders/[id] - Get a specific order
export async function GET(request, { params }) {
  try {
    // Verify authentication
    const authHeader = request.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No token provided' }, { status: 401 });
    }

    const token = authHeader.substring(7);
    jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');

    await connectToDatabase();

    const { id } = await params;
    const order = await Order.findById(id).populate('createdBy', 'name email').populate({
        path: 'slotId',
        select: 'name status type capacity currentOrders',
        model: 'LechonSlot',
        populate: {
            path: 'currentOrders',
            select: '_id'
        }
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    return NextResponse.json({ order });
  } catch (error) {
    console.error('Get order error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PUT /api/orders/[id] - Update an order
export async function PUT(request, { params }) {
  try {
    // Verify authentication
    const authHeader = request.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No token provided' }, { status: 401 });
    }

    const token = authHeader.substring(7);
    jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');

    await connectToDatabase();

    const { id } = await params;
    const updateData = await request.json();

    // Remove fields that shouldn't be updated directly
    delete updateData._id;
    delete updateData.createdAt;
    delete updateData.createdBy;

    // Convert date strings to Date objects if provided
    if (updateData.dateReceived) {
      updateData.dateReceived = new Date(updateData.dateReceived);
    }
    if (updateData.dateCooked) {
      updateData.dateCooked = new Date(updateData.dateCooked);
    }

    const updatedOrder = await Order.findByIdAndUpdate(
      id,
      updateData,
      { new: true, runValidators: true }
    ).populate('createdBy', 'name email').populate({
        path: 'slotId',
        select: 'name status type capacity currentOrders',
        model: 'LechonSlot',
        populate: {
            path: 'currentOrders',
            select: '_id'
        }
    });

    if (!updatedOrder) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    return NextResponse.json({
      message: 'Order updated successfully',
      order: updatedOrder
    });
  } catch (error) {
    console.error('Update order error:', error);

    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(err => err.message);
      return NextResponse.json({ error: messages.join(', ') }, { status: 400 });
    }

    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/orders/[id] - Delete an order
export async function DELETE(request, { params }) {
  try {
    // Verify authentication
    const authHeader = request.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No token provided' }, { status: 401 });
    }

    const token = authHeader.substring(7);
    jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');

    await connectToDatabase();

    const { id } = await params;

    // Free the slot first, so a failed delete can simply be retried
    const slot = await LechonSlot.findOneAndUpdate(
      { currentOrders: id },
      {
        $pull: { currentOrders: id },
        $set: { 'history.$[entry].endCooking': new Date() },
      },
      { arrayFilters: [{ 'entry.orderId': new mongoose.Types.ObjectId(id), 'entry.endCooking': null }] }
    );
    if (slot) {
      // Only an occupied slot is reopened; maintenance and out_of_order are kept
      await LechonSlot.updateOne(
        {
          _id: slot._id,
          status: 'occupied',
          $expr: { $lt: [{ $size: '$currentOrders' }, '$capacity'] },
        },
        { status: 'available' }
      );
    }

    const deletedOrder = await Order.findByIdAndDelete(id);

    if (!deletedOrder) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    return NextResponse.json({ message: 'Order deleted successfully' });
  } catch (error) {
    console.error('Delete order error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}