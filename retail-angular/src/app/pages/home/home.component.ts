import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="home-container">
      <h2>Welcome to Retail POS</h2>
      <div class="dashboard-grid">
        <div class="card">
          <div class="card-icon">📊</div>
          <h3>Today's Sales</h3>
          <p class="amount">$1,245.50</p>
        </div>
        <div class="card">
          <div class="card-icon">🧾</div>
          <h3>Transactions</h3>
          <p class="amount">42</p>
        </div>
        <div class="card">
          <div class="card-icon">📦</div>
          <h3>Products</h3>
          <p class="amount">156</p>
        </div>
        <div class="card">
          <div class="card-icon">👥</div>
          <h3>Customers</h3>
          <p class="amount">89</p>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .home-container {
      padding: 2rem;
      max-width: 1200px;
      margin: 0 auto;

      h2 {
        color: #333;
        margin-bottom: 2rem;
      }

      .dashboard-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
        gap: 1.5rem;

        .card {
          background: white;
          padding: 2rem;
          border-radius: 12px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.1);
          text-align: center;
          transition: transform 0.3s;

          &:hover {
            transform: translateY(-5px);
            box-shadow: 0 4px 12px rgba(0,0,0,0.15);
          }

          .card-icon {
            font-size: 3rem;
            margin-bottom: 1rem;
          }

          h3 {
            color: #666;
            font-size: 1rem;
            margin: 0.5rem 0;
          }

          .amount {
            font-size: 2rem;
            font-weight: bold;
            color: #667eea;
            margin: 0;
          }
        }
      }
    }
  `]
})
export class HomeComponent { }
